/** PDF av dekkets egne sidekomponenter, tegnet i brukerens nettleser. */

import { toCanvas } from 'html-to-image'
import { jsPDF } from 'jspdf'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { deckAssetIds } from '../../domain/commands/assets'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../domain/constants'
import { fillBaseColor, type Fill } from '../../domain/fill'
import { webFontSpecs, webFontsFor, themeFontStacks } from '../../domain/fonts'
import { deckLogoLayout } from '../../domain/logo'
import { deckPages, deckProgress, deckSectionColors, pageSlide, type DeckPage } from '../../domain/pages'
import { citationLabelsFor } from '../../domain/references'
import type { Presentation } from '../../domain/types'
import { inlineFontFaces } from '../../fonts/inlineFaces'
import { facesReady } from '../fonts'
import type { SlaidsRepository } from '../../persistence/repository'
import { AssetSourceProvider, type AssetUrlSource } from '../../state/assetSource'
import { DeckPageView } from '../slide/DeckPageView'
import { emulateBackdropFilters } from './backdropEmulation'
import { SlideRenderProvider } from '../slide/SlideRenderContext'

export interface PresentationPdfOptions {
  /** Brukeren hvis visningsvalg eksporten skal følge. Lokalt lager bruker null. */
  ownerId?: string | null
  onProgress?: (completedPages: number, totalPages: number) => void
}

/**
 * Returnerer en ferdig PDF uten å endre eller publisere presentasjonen.
 * Én side og ett lerret om gangen begrenser minnebruken for store dekk.
 * Miniapper tegnes bare som forsider av den vanlige DeckPageView-komponenten.
 */
export async function exportPresentationPdf(
  repository: SlaidsRepository,
  presentationId: string,
  options: PresentationPdfOptions = {},
): Promise<Blob> {
  const [presentation, settings] = await Promise.all([
    repository.loadPresentation(presentationId),
    repository.getUserSettings(options.ownerId ?? null),
  ])
  const pages = deckPages(presentation, { citationStyle: settings.citationStyle })
  if (pages.length === 0) throw new Error('Presentasjonen har ingen sider å eksportere.')
  options.onProgress?.(0, pages.length)

  const families = webFontsFor(themeFontStacks(presentation.theme))
  const fonts = await inlineFontFaces(families)
  if (fonts.missing.length > 0) {
    throw new Error(`Kunne ikke laste skrifttypene ${fonts.missing.join(', ')}. Prøv igjen når du er tilkoblet nettet.`)
  }

  // Flaten må ha vanlig layout og synlighet for å kunne fotograferes. Den står
  // utenfor skjermen og kan ikke få tastaturfokus eller fange brukerens klikk.
  const host = document.createElement('div')
  host.setAttribute('data-slaids-pdf', '')
  host.setAttribute('aria-hidden', 'true')
  host.inert = true
  Object.assign(host.style, {
    position: 'fixed',
    left: '-100000px',
    top: '0',
    width: `${SLIDE_WIDTH}px`,
    height: `${SLIDE_HEIGHT}px`,
    pointerEvents: 'none',
  })
  const styles = document.createElement('style')
  styles.textContent = `${fonts.css}\n[data-slaids-pdf] * { transition: none !important; animation: none !important; }`
  const stage = document.createElement('div')
  Object.assign(stage.style, { width: `${SLIDE_WIDTH}px`, height: `${SLIDE_HEIGHT}px` })
  host.append(styles, stage)
  document.body.append(host)
  const root = createRoot(stage)

  try {
    const fontSpecs = webFontSpecs(families).map(({ spec }) => spec)
    const colors = deckSectionColors(pages)
    const renderValue = {
      theme: presentation.theme,
      ...citationLabelsFor(presentation, settings.citationStyle),
      sectionColors: colors,
      progress: deckProgress(pages),
      logo: deckLogoLayout(presentation),
      isStatic: true,
    }
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'px',
      format: [SLIDE_WIDTH, SLIDE_HEIGHT],
      hotfixes: ['px_scaling'],
      compress: true,
    })
    pdf.setProperties({ title: presentation.title, creator: 'Slaids' })

    for (const [index, page] of pages.entries()) {
      const assets = await pageAssets(repository, presentation, page)
      flushSync(() => {
        root.render(
          <AssetSourceProvider value={assets}>
            <SlideRenderProvider value={renderValue}>
              <DeckPageView key={page.id} page={page} />
            </SlideRenderProvider>
          </AssetSourceProvider>,
        )
      })
      // Bilder finnes synkront i første render; decode venter på selve pikslene.
      // Bakgrunnsbildene (mesh-gradientenes stillbilder) kontrolleres på samme
      // måte: html-to-image fortsetter stille uten et bilde den ikke kan hente.
      await Promise.all([...stage.querySelectorAll('img')].map(waitForImage))
      await Promise.all(backgroundImageSources(stage).map(waitForBackground))
      await waitForFonts(fontSpecs, stage, index)
      // Tilpasningen av soner og titler reagerer på bilder og fonter i neste
      // bildeframe. Den påfølgende framen gir React tid til å tegne svaret.
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      })

      // html-to-image tegner ikke `backdrop-filter`: lysstyrken og uskarpheten
      // bak gjennomsiktige kort tegnes som vanlige filtre (§ 14.4).
      const restoreBackdrops = emulateBackdropFilters(stage)
      const canvas = await toCanvas(stage, {
        width: SLIDE_WIDTH,
        height: SLIDE_HEIGHT,
        pixelRatio: 2,
        fontEmbedCSS: [fonts.css, exactFontSizes(stage)].filter(Boolean).join('\n'),
        // Alle bilder er allerede hentet gjennom brukerens repository. En
        // manglende fil avvises før rasteriseringen, aldri som et tomt felt.
        // Bare grunnfargen under siden: en gradient tegnes av siden selv, så
        // den får ikke et ekstra fyll over seg (§ 14.1).
        backgroundColor: baseOf(colors.get(page.id)?.background),
      }).finally(restoreBackdrops)
      try {
        if (index > 0) pdf.addPage([SLIDE_WIDTH, SLIDE_HEIGHT], 'landscape')
        pdf.addImage(canvas, 'PNG', 0, 0, SLIDE_WIDTH, SLIDE_HEIGHT, undefined, 'FAST')
      } finally {
        canvas.width = 0
        canvas.height = 0
      }
      options.onProgress?.(index + 1, pages.length)
    }
    return pdf.output('blob')
  } finally {
    root.unmount()
    host.remove()
  }
}

/**
 * html-to-image runder skriftstørrelser når den kopierer beregnede stiler.
 * Bevar nettleserens faktiske mål med regler som settes inn etter kopieringen,
 * slik at tekst og tilpasningen som allerede er målt, beholder samme størrelse.
 */
function exactFontSizes(stage: HTMLElement): string {
  const sizes = new Map<string, string>()
  for (const element of [stage, ...stage.querySelectorAll('*')]) {
    const size = getComputedStyle(element).fontSize
    if (!size) continue
    let id = sizes.get(size)
    if (id === undefined) {
      id = String(sizes.size)
      sizes.set(size, id)
    }
    element.setAttribute('data-slaids-pdf-font', id)
  }
  return [...sizes].map(([size, id]) =>
    `[data-slaids-pdf-font="${id}"] { font-size: ${size} !important; }`,
  ).join('\n')
}

/**
 * Vent på skriftfilene for teksten siden faktisk tegner, også referanser og
 * andre skriftsystemer (`facesReady`), og stopp eksporten om en av dem ikke
 * kunne lastes: en side i reservefonten er ikke en riktig PDF.
 */
async function waitForFonts(specs: readonly string[], stage: HTMLElement, index: number): Promise<void> {
  const ready = await facesReady(document.fonts, specs, stage.textContent ?? '').catch(() => false)
  if (!ready) throw new Error(`Skrifttypene for side ${index + 1} er ikke klare. Prøv PDF-eksporten igjen.`)
  await document.fonts.ready
}

async function pageAssets(
  repository: SlaidsRepository,
  presentation: Presentation,
  page: DeckPage,
): Promise<AssetUrlSource> {
  const slide = pageSlide(page)
  const urls = new Map<string, string>()
  if (slide) {
    for (const assetId of deckAssetIds({ theme: presentation.theme, slides: [slide] })) {
      const stored = await repository.getAsset(assetId)
      if (!stored) throw new Error(`Filen «${assetId}» mangler. PDF-en ble ikke eksportert.`)
      const blob = new Blob([stored.blob], { type: stored.ref.mimeType })
      urls.set(assetId, await dataUrl(blob))
    }
  }
  return {
    id: `pdf:${page.id}`,
    resolveSync: (assetId) => urls.get(assetId) ?? null,
    resolve: (assetId) => Promise.resolve(urls.has(assetId) ? { url: urls.get(assetId)! } : null),
  }
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error ?? new Error('Kunne ikke lese bildefilen.'))
    reader.readAsDataURL(blob)
  })
}

async function waitForImage(image: HTMLImageElement): Promise<void> {
  try {
    await image.decode()
  } catch {
    throw new Error('Et bilde kunne ikke tegnes. PDF-en ble ikke eksportert.')
  }
  if (image.naturalWidth === 0 || image.naturalHeight === 0) {
    throw new Error('Et bilde er tomt. PDF-en ble ikke eksportert.')
  }
}

/** Adressene til rasterbildene i CSS-bakgrunnene under `root`, hver én gang. */
function backgroundImageSources(root: HTMLElement): string[] {
  const sources = new Set<string>()
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const [, source] of getComputedStyle(element).backgroundImage.matchAll(/url\("([^"]+)"\)/g)) {
      if (!source.startsWith('data:image/svg+xml')) sources.add(source)
    }
  }
  return [...sources]
}

async function waitForBackground(source: string): Promise<void> {
  const image = new Image()
  image.src = source
  await waitForImage(image)
}

function baseOf(fill: Fill | undefined): string | undefined {
  return fill === undefined ? undefined : fillBaseColor(fill)
}
