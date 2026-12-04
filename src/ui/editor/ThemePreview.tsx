/**
 * Temaeditorens forhåndsvisning: en liten komposisjon tegnet av den ekte
 * rendreren.
 *
 * Det er ikke en etterligning av en slide, men en slide – en vanlig
 * innholdsslide som aldri lagres – tegnet med `SlideView`, slik stage,
 * miniatyrbildene, presentasjonsmodus og headless rendering tegner hver slide.
 * Fonter, størrelser, luft, skygger, aksenter og kortutseende kommer derfor fra
 * nøyaktig de samme reglene, og forhåndsvisningen kan ikke gli fra resultatet.
 * Se § 15.1.
 *
 * Sliden har en ekte slidetittel, venstrejustert: da vises alle slidetittelens
 * utseender (også en pille festet til kanten, som bare finnes ved venstre- og
 * høyrejustering) og logoen på tittelens rad nøyaktig slik dekket tegner dem. Under sliden står inndelingspillen
 * (`ThemePillStrip`), tegnet av den samme komponenten som på inndelingssidene
 * (`TitlePill`), på forsidens bakgrunn og i forsidens aksent.
 *
 * Boksen er `BoundedPreview`, så komposisjonen alltid er helt synlig: den
 * krymper med dialogen og vinduet, og verken scroller eller klippes.
 */

import { useMemo, useState, type CSSProperties } from 'react'
import { createCardBody, createContainer, createTitledCard, createUntitledCard } from '../../domain/content'
import { SLIDE_HEIGHT, SLIDE_WIDTH, titlePillZoneHeightFor } from '../../domain/constants'
import { fillCss } from '../../domain/fill'
import { themeMetrics } from '../../domain/metrics'
import { createLeaf, createSplit } from '../../domain/layout'
import { createSlide } from '../../domain/presentation'
import { ACCENT_NODE, titleDoc } from '../../domain/richdoc'
import type { CardBody, ContentSlide, PresentationTheme, RichNode } from '../../domain/types'
import type { DeckLogoLayout } from '../../domain/logo'
import type { Fill } from '../../domain/fill'
import { PageColorsProvider, SlideRenderProvider } from '../slide/SlideRenderContext'
import { RichDocView } from '../slide/RichDocView'
import { SlideView } from '../slide/SlideView'
import { TitlePill } from '../slide/TitlePill'
import { BoundedPreview } from './BoundedPreview'

/** Luften mellom sliden og tittelpillene, i slidens enheter. */
const PILL_STRIP_SEPARATION = 40

/** Stripen med tittelpillene: én pille høy, med temaets gap over og under. */
function pillStripHeight(theme: PresentationTheme): number {
  const metrics = themeMetrics(theme)
  return titlePillZoneHeightFor(metrics.titleFontSize) + metrics.gap * 2
}

/** Inndelingspillen slik dekket tegner den, på forsidens bakgrunn. */
function ThemePillStrip({ theme, background, accent }: { theme: PresentationTheme; background: Fill; accent: Fill }) {
  const metrics = themeMetrics(theme)
  return (
    <PageColorsProvider colors={{ background, accent }}>
      <div
        className="theme-preview__pills"
        data-testid="theme-preview-pills"
        style={{
          height: pillStripHeight(theme),
          gap: metrics.gap,
          background: fillCss(background),
        }}
      >
        <TitlePill
          className="section-pill section-pill--title"
          data-testid="theme-preview-section-pill"
          fill={accent}
          fontSize={metrics.titleFontSize}
        >
          <RichDocView doc={titleDoc('Inndeling')} className="rich-doc--title" field="title" />
        </TitlePill>
      </div>
    </PageColorsProvider>
  )
}

/** Ingen fremdriftsindikator: komposisjonen er ikke en side i dekket. */
const PREVIEW_GEOMETRY = { progressHeight: 0 }

/** En blokk midtstilt vannrett. Loddrett midtstilling er feltets (`verticalAlign`). */
function centred(type: string, text: string, attrs: Record<string, unknown> = {}): RichNode {
  return { type, attrs: { ...attrs, textAlign: 'center' }, content: [{ type: 'text', text }] }
}

/** Ett felt med disse blokkene, midtstilt loddrett. */
function centredBody(...blocks: RichNode[]): CardBody {
  const body = createCardBody(1)
  return {
    ...body,
    subfields: [{ ...body.subfields[0], doc: { type: 'doc', content: blocks }, verticalAlign: 'middle' }],
  }
}

/** Slidetittelen i eksemplet. */
export const PREVIEW_SLIDE_TITLE = 'Slidetittel'

/**
 * Komposisjonen: en slidetittel, og under den til venstre et kort med tittel,
 * til høyre en sone delt i en beholder over et kort uten tittel. Bygd av
 * domenets egne fabrikker, så den er et gyldig sonetre og tegnes som ethvert
 * annet.
 */
export function themePreviewSlide(): ContentSlide {
  const titled = createTitledCard()
  const card = {
    ...titled,
    title: { type: 'doc' as const, content: [centred('paragraph', 'Tittel')] },
    body: centredBody(
      centred(ACCENT_NODE, 'Aksent', { level: 1 }),
      centred('paragraph', 'Slik ser brødtekst ut.'),
    ),
  }
  const container = createContainer(centredBody(centred('paragraph', 'Her er mer brødtekst.')))
  const untitled = {
    ...createUntitledCard(),
    body: centredBody(centred('paragraph', 'Og her er atter mer brødtekst.')),
  }
  return {
    ...createSlide({ hasTitle: false }),
    title: { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'left' }, content: [{ type: 'text', text: PREVIEW_SLIDE_TITLE }] }] },
    root: createSplit('x', [1, 1], [
      createLeaf(card),
      createSplit('y', [1, 1], [createLeaf(container), createLeaf(untitled)]),
    ]),
  }
}

export function ThemePreview({
  theme,
  background,
  accent,
  logo = null,
}: {
  theme: PresentationTheme
  /** Forsidens farger: det leseren møter først. */
  background: Fill
  accent: Fill
  /** Dekkets logo, i den størrelsen og på den plassen den har på dekkets slides. */
  logo?: DeckLogoLayout | null
}) {
  // Én komposisjon per visning: id-ene er dens egne og betyr ingenting.
  const [slide] = useState(themePreviewSlide)
  const value = useMemo(
    () => ({
      theme,
      numbering: new Map(),
      sectionColors: new Map([[slide.id, { background, accent }]]),
      progress: new Map(),
      logo,
      // Statisk: ingen redigeringshjelp, heller ikke merket for forminsket tekst.
      isStatic: true,
    }),
    [theme, slide.id, background, accent, logo],
  )

  // Komposisjonen er en hel slide uten fremdriftsindikator, med inndelingspillen under.
  const size = { width: SLIDE_WIDTH, height: SLIDE_HEIGHT + PILL_STRIP_SEPARATION + pillStripHeight(theme) }

  return (
    <BoundedPreview size={size} className="theme-preview" testId="theme-preview">
      {(scale) => (
        <div
          className="theme-preview__drawing"
          inert
          aria-hidden="true"
          style={{ width: SLIDE_WIDTH * scale, height: size.height * scale }}
        >
          <div
            className="theme-preview__parts"
            style={
              {
                width: SLIDE_WIDTH,
                height: size.height,
                gap: PILL_STRIP_SEPARATION,
                transform: `scale(${scale})`,
                transformOrigin: 'top left',
                // Rammen rundt hver del er like tynn og like avrundet på skjermen
                // uansett skala.
                '--theme-preview-scale': scale,
              } as CSSProperties
            }
          >
            <SlideRenderProvider value={value}>
              <SlideView slide={slide} geometryOptions={PREVIEW_GEOMETRY} />
              <ThemePillStrip theme={theme} background={background} accent={accent} />
            </SlideRenderProvider>
          </div>
        </div>
      )}
    </BoundedPreview>
  )
}
