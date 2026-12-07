/**
 * One page of a deck as a complete, self-contained HTML document.
 *
 * This is the whole of the preview's "renderer", and the point is how little of
 * it there is. The markup comes from `DeckPageView` — the same component
 * presentation mode, the shared view and the filmstrip draw — inside the same
 * `SlideRenderProvider` `PresentationPlayer` builds, under the app's own
 * stylesheets. There is no geometry here, no typography, no fit rule and no
 * layout: those live where they already lived, and a change to any of them
 * changes the preview without anybody editing this file.
 *
 * What this file *does* own is the page around the slide, which the browser
 * normally gets from `index.html` and `main.tsx`:
 *
 *  - the two stylesheets, inlined (`styles.ts`);
 *  - the web fonts the theme names, already fetched and embedded by
 *    `fonts.ts` — so the page loads nothing over the network, which is both
 *    twelve seconds a picture and one fewer thing that can be unreachable from
 *    a serverless container. A family that could not be fetched is linked
 *    instead, as a backstop;
 *  - a viewport-sized frame at the logical 1600×900, with no transform.
 *    Scaling is the rasterizer's `deviceScaleFactor`, so layout happens at the
 *    exact size the design space is defined in and only the sampling changes —
 *    a CSS transform would instead lay the slide out at one size and stretch
 *    the result, which is not what an audience sees.
 *
 * Nothing in the document runs, and in the ordinary case it fetches nothing
 * either: there is no script tag, the slide is static markup, the fonts are
 * embedded and a stored SVG is drawn through an `<img>` from a `data:` URL,
 * exactly as in the app — so it cannot execute either. See `domain/svg.ts` for
 * the sanitisation it has already been through.
 */

import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_BACKGROUND_COLOR, SLIDE_HEIGHT, SLIDE_WIDTH } from '../domain/constants'
import { fillBaseColor } from '../domain/fill'
import { googleFontsHref } from '../domain/fonts'
import { deckPages, deckProgress, deckSectionColors, type DeckPage } from '../domain/pages'
import { citationLabelsFor } from '../domain/references'
import type { StepState } from '../domain/presentationSteps'
import type { Presentation } from '../domain/types'
import { deckLogoLayout } from '../domain/logo'
import { AssetSourceProvider, type AssetUrlSource } from '../state/assetSource'
import { DeckPageView } from '../ui/slide/DeckPageView'
import { PageStepProvider, SlideRenderProvider, type SlideRenderValue } from '../ui/slide/SlideRenderContext'
import { previewFontFamilies, type PreviewFonts } from './fonts'
import { PREVIEW_STYLESHEETS } from './styles'

export interface PreviewDocumentRequest {
  presentation: Presentation
  page: DeckPage
  /** Already resolved; see `assets.ts` for why it has to be synchronous. */
  assets: AssetUrlSource
  /**
   * The theme's faces, already fetched.
   *
   * Omitted means "link them all", which is what the app does and what the
   * document tests read: the embedding is an optimisation of *where* the bytes
   * come from, not a change to which faces the page uses.
   */
  fonts?: PreviewFonts
  /**
   * Tilstanden i et presentasjonstrinn (§ 24.1 E), tegnet statisk. Utelatt
   * tegnes alt innhold, med nøyaktig samme markup som før trinnene fantes.
   */
  step?: StepState
}

export interface PreviewDocument {
  html: string
  /** The logical size the document lays out at, before any device scaling. */
  width: number
  height: number
  /** Web-font families the page is waiting for, for the rasterizer to confirm. */
  fontFamilies: string[]
}

/**
 * The frame, and only the frame.
 *
 * Everything here is either something `index.html` does (no margin, one box) or
 * something a screenshot needs (no scrollbars, and a ground in the deck's own
 * background so a subpixel edge blends with the colour it blends with on
 * screen). It comes after the app's sheets so it wins over `global.css`'s
 * chrome background, which is the app's dark shell rather than anything a slide
 * sits on.
 */
function frameCss(backgroundColor: string): string {
  return `
html, body {
  margin: 0;
  padding: 0;
  width: ${SLIDE_WIDTH}px;
  height: ${SLIDE_HEIGHT}px;
  overflow: hidden;
  background: ${backgroundColor};
}
.slaids-preview {
  position: relative;
  width: ${SLIDE_WIDTH}px;
  height: ${SLIDE_HEIGHT}px;
  overflow: hidden;
}`
}

export function previewDocument(request: PreviewDocumentRequest): PreviewDocument {
  const { presentation, page } = request
  const pages = deckPages(presentation)
  const fonts = documentFonts(presentation, request.fonts)
  const markup = pageMarkup(request.assets, renderValue(request, pages), page, request.step)
  return {
    html: documentHtml(
      fonts,
      frameCss(pageBackground(pages, page)),
      `<div class="slaids-preview" data-page-kind="${page.kind}">${markup}</div>`,
    ),
    width: SLIDE_WIDTH,
    height: SLIDE_HEIGHT,
    fontFamilies: fonts.families,
  }
}

export interface DeckDocumentRequest extends Omit<PreviewDocumentRequest, 'page' | 'step'> {
  /**
   * Sidene som skal med, i rekkefølge. Utelatt betyr hele dekket, slik
   * `deckPages` gir det med eierens henvisningsformat.
   */
  pages?: readonly DeckPage[]
}

export interface DeckDocument extends PreviewDocument {
  pageCount: number
}

/**
 * Hele dekket som ett utskriftsdokument: én side per slide, i samme markup og
 * med de samme stilarkene som `previewDocument` gir én side av gangen.
 *
 * Ett dokument fremfor én PDF per side er et bevisst valg. Chromium bygger da
 * inn hver skrifttype én gang for hele filen, og et bilde som står på flere
 * slides lagres én gang. Siden får nøyaktig slidens mål gjennom `@page`, uten
 * marger, så utskriften verken skalerer eller flytter noe.
 */
export function deckDocument(request: DeckDocumentRequest): DeckDocument {
  const { presentation } = request
  const deck = deckPages(presentation)
  const pages = request.pages ?? deck
  const fonts = documentFonts(presentation, request.fonts)
  const value = renderValue(request, deck)
  const body = pages
    .map(
      (page) =>
        `<section class="slaids-preview slaids-print-page" data-page-kind="${page.kind}" style="--slaids-print-background:${value.sectionColors.get(page.id)?.background ?? DEFAULT_BACKGROUND_COLOR}">${pageMarkup(request.assets, value, page)}</section>`,
    )
    .join('\n')
  return {
    html: documentHtml(fonts, printFrameCss(), body),
    width: SLIDE_WIDTH,
    height: SLIDE_HEIGHT,
    fontFamilies: fonts.families,
    pageCount: pages.length,
  }
}

/**
 * Rammen for utskrift. Siden er slidens egen størrelse i CSS-piksler, og
 * fargene skrives ut som de er (`print-color-adjust`), med bakgrunner og alt.
 * Nettleseren skal ikke spare blekk på en presentasjon.
 */
function printFrameCss(): string {
  return `
@page {
  size: ${SLIDE_WIDTH}px ${SLIDE_HEIGHT}px;
  margin: 0;
}
html, body {
  margin: 0;
  padding: 0;
  width: ${SLIDE_WIDTH}px;
  background: transparent;
}
* {
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.slaids-print-page {
  position: relative;
  width: ${SLIDE_WIDTH}px;
  height: ${SLIDE_HEIGHT}px;
  overflow: hidden;
  break-after: page;
  break-inside: avoid;
  background: var(--slaids-print-background);
}
.slaids-print-page:last-child {
  break-after: auto;
}`
}

function documentFonts(presentation: Presentation, fonts: PreviewFonts | undefined): PreviewFonts {
  return (
    fonts ?? {
      css: '',
      linkFamilies: previewFontFamilies(presentation.theme),
      families: previewFontFamilies(presentation.theme),
    }
  )
}

/**
 * Grunnfargen under siden. En gradient tegnes av siden selv; her trengs bare
 * én farge som en kant kan blande seg med (§ 14.1).
 */
function pageBackground(pages: readonly DeckPage[], page: DeckPage): string {
  return fillBaseColor(deckSectionColors(pages).get(page.id)?.background ?? DEFAULT_BACKGROUND_COLOR)
}

/**
 * Det `PresentationPlayer` legger rundt hver side, utledet én gang for hele
 * dekket: de samme henvisningene, seksjonsfargene og fremdriften som publikum ser.
 */
function renderValue(
  request: Omit<PreviewDocumentRequest, 'page'>,
  pages: readonly DeckPage[],
): SlideRenderValue {
  const { presentation } = request
  return {
    theme: presentation.theme,
    // De samme henvisningene som publikum ser, utledet fra hele dekket med
    // eierens valgte format.
    ...citationLabelsFor(presentation),
    // Both derived from the same page list the page itself came out of — see
    // `operations/preview.ts` — so a preview draws the indicator and the
    // section colours the audience sees on that page.
    sectionColors: deckSectionColors(pages),
    progress: deckProgress(pages),
    logo: deckLogoLayout(presentation),
    isStatic: true,
  }
}

/** Én side, tegnet av `DeckPageView` i konteksten `renderValue` gir. */
function pageMarkup(assets: AssetUrlSource, value: SlideRenderValue, page: DeckPage, step?: StepState): string {
  // Et trinn tegnes statisk: uten `timing` er hver endring momentan (§ 24.1 E).
  // Uten trinn finnes ingen provider, og markupen er den samme som før.
  const view = <DeckPageView page={page} />
  return renderToStaticMarkup(
    <AssetSourceProvider value={assets}>
      <SlideRenderProvider value={value}>
        {step ? <PageStepProvider value={{ state: step }}>{view}</PageStepProvider> : view}
      </SlideRenderProvider>
    </AssetSourceProvider>,
  )
}

function documentHtml(fonts: PreviewFonts, frame: string, body: string): string {
  const fontLinks = fonts.linkFamilies.length
    ? [
        '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
        ...fonts.linkFamilies.map(
          (family) => `<link rel="stylesheet" href="${googleFontsHref(family)}">`,
        ),
      ].join('\n')
    : ''

  // The faces first: a `@font-face` has to be known before the rules that use
  // the family, and the app's own sheets are those rules.
  const styles = [fonts.css, ...PREVIEW_STYLESHEETS, frame]
    .filter((css) => css.length > 0)
    .map((css) => `<style>${css}</style>`)
    .join('\n')

  return `<!doctype html>
<html lang="no">
<head>
<meta charset="utf-8">
${fontLinks}
${styles}
</head>
<body>
${body}
</body>
</html>`
}
