/** Shared rendering context for slide content: theme, citations, colours and assets. */

import { createContext, useContext, useMemo } from 'react'
import type { GeometryOptions } from '../../domain/geometry'
import type { DeckLogoLayout } from '../../domain/logo'
import { geometryForTheme } from '../../domain/metrics'
import { DEFAULT_BACKGROUND_COLOR, DEFAULT_PILL_COLOR } from '../../domain/constants'
import { renderThemeFonts } from '../../domain/fonts'
import type { DeckProgress, DeckSectionColors, SectionColors } from '../../domain/pages'
import type { CitationLabelContext } from '../../domain/references'
import type { PresentationTheme } from '../../domain/types'
import type { MotionPlan, SlidePose } from '../../domain/keyframes/types'
import { defaultTheme } from '../../domain/presentation'

export interface SlideRenderValue extends CitationLabelContext {
  theme: PresentationTheme
  /**
   * The colours each page of the deck is drawn in — see `deckSectionColors`.
   *
   * Deck-wide information a single page cannot derive on its own, exactly like
   * `numbering` and `progress`: which section governs a page depends on every
   * page before it. Keeping it here rather than passing it page by page is what
   * lets the stage, the thumbnails, presentation mode and a rendered preview
   * all draw the same colours without four call sites remembering to hand them
   * over.
   *
   * A page that is not in the map falls back to the deck's starting colours —
   * which is offscreen measurement, where there is no deck to be a page of, and
   * where colour is never fit-relevant anyway.
   */
  sectionColors: DeckSectionColors
  /**
   * Where each page of the deck sits in it — what the progress indicator draws.
   *
   * A page that is not in the map draws no indicator — which is the front page,
   * and offscreen measurement.
   */
  progress: DeckProgress
  /**
   * Logoen slik den tegnes i dette dekket – `deckLogoLayout`, regnet ut én gang
   * per dekk av den som har hele dekket. `null` uten logo, og i offscreen
   * måling og forhåndsvisninger som ikke er en side i et dekk.
   */
  logo: DeckLogoLayout | null
  /** Rendering is static (presentation mode, thumbnails, measurement). */
  isStatic: boolean
  /**
   * What a click on a citation does, when anything.
   *
   * The editor opens the reference list on the reference that was clicked;
   * presentation mode, thumbnails and offscreen measurement pass nothing, so
   * the pill stays inert text there.
   */
  onCitationClick?: (referenceIds: string[]) => void
}


/** What a deck is drawn in before any section has had its say. */
export const DEFAULT_SECTION_COLORS: SectionColors = {
  accent: DEFAULT_PILL_COLOR,
  background: DEFAULT_BACKGROUND_COLOR,
}

const fallback: SlideRenderValue = {
  theme: defaultTheme(),
  numbering: new Map(),
  sectionColors: new Map(),
  progress: new Map(),
  logo: null,
  isStatic: true,
}

const SlideRenderContext = createContext<SlideRenderValue>(fallback)

/**
 * The colours of the one page currently being drawn.
 *
 * Separate from the deck-wide context because a deck's renderers draw many
 * pages inside one provider — the filmstrip draws all of them — so "which
 * colours apply here" is a property of the subtree rather than of the deck.
 * Every page renderer opens with `PageColorsProvider`, and everything under it,
 * however deep, reads the answer instead of being handed it.
 */
const PageColorsContext = createContext<SectionColors>(DEFAULT_SECTION_COLORS)

export function SlideRenderProvider({
  value,
  children,
}: {
  value: SlideRenderValue
  children: React.ReactNode
}) {
  // Den samme verdien inn gir den samme ut, så sliden ikke tegnes på nytt uten grunn.
  const renderedValue = useMemo(() => {
    const fonts = renderThemeFonts(value.theme.fonts)
    return fonts === value.theme.fonts ? value : { ...value, theme: { ...value.theme, fonts } }
  }, [value])
  return <SlideRenderContext.Provider value={renderedValue}>{children}</SlideRenderContext.Provider>
}

export function useSlideRender(): SlideRenderValue {
  return useContext(SlideRenderContext)
}

/**
 * Geometrien en vanlig slide i dette dekket tegnes med: temaets gap og
 * tittelsone, og stripen logoen reserverer. Det samme svaret `geometryForDeck`
 * gir kommandoene, bare lest fra det som allerede er regnet ut for dekket.
 */
export function useSlideGeometryOptions(): GeometryOptions {
  const { theme, logo } = useSlideRender()
  return useMemo(
    () => ({ ...geometryForTheme(theme), logo: logo?.slides?.reservation ?? null }),
    [theme, logo],
  )
}

export function PageColorsProvider({
  colors,
  children,
}: {
  colors: SectionColors
  children: React.ReactNode
}) {
  return <PageColorsContext.Provider value={colors}>{children}</PageColorsContext.Provider>
}

export function usePageColors(): SectionColors {
  return useContext(PageColorsContext)
}

/** The colours a page id inherits, or the deck's starting pair when unknown. */
export function useSectionColorsFor(pageId: string): SectionColors {
  const { sectionColors } = useSlideRender()
  return sectionColors.get(pageId) ?? DEFAULT_SECTION_COLORS
}

/**
 * Nøkkelbildet én side vises i (§ 24.2 H): de egne verdiene til hvert element
 * (`slidePoseAt`), og bevegelsen inn dit når den skal spilles (`motionPlan`).
 *
 * Som sidens farger hører det til ett sideundertre, ikke til dekket: en scene
 * kan tegne flere sider samtidig – filmstripen alle, spilleren den som kommer
 * inn og den som går ut – og hver av dem har sitt eget nøkkelbilde eller ingen.
 * Uten det – editoren, vanlige miniatyrer, PDF og forhåndsbildene – tegnes
 * sliden nøyaktig som før, med alt innhold.
 *
 * Et nytt `motion`-objekt starter en bevegelse, og det samme objektet lar den
 * gå videre. `null` legger alt på plass med en gang.
 */
export interface PagePose {
  pose: SlidePose
  motion: MotionPlan | null
}

const PagePoseContext = createContext<PagePose | null>(null)

export function PagePoseProvider({ value, children }: { value: PagePose | null; children: React.ReactNode }) {
  return <PagePoseContext.Provider value={value}>{children}</PagePoseContext.Provider>
}

/** Nøkkelbildet siden som tegnes nå vises i, eller `null` når den vises som vanlig. */
export function usePagePose(): PagePose | null {
  return useContext(PagePoseContext)
}
