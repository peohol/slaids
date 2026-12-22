/**
 * Miniatyrene i filmstripen: selve sidene, tegnet små.
 *
 * Filmstripen selv følger med på alt i dekket og tegnes ofte – for hvert tegn
 * som skrives. En miniatyr er en hel side på 1600 × 900, så den tegnes bare på
 * nytt når noe som synes i den, er endret, og ikke før den er i nærheten av
 * synsfeltet:
 *
 * - `ThumbRenderScope` gir miniatyrene dekkets tema, nummerering, farger og
 *   fremdrift, og skifter verdi bare når innholdet i dem er et annet.
 * - `PagePicture` sammenligner siden og nøkkelbildet den viser.
 * - `Thumb` venter med å tegne til miniatyren er ett synsfelt unna eller nærmere.
 */

import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../domain/constants'
import { canHaveKeyframes } from '../../domain/keyframes/elements'
import { poseOf } from '../../domain/keyframes/pose'
import type { Keyframe } from '../../domain/keyframes/types'
import type { DeckPage } from '../../domain/pages'
import { sameJson } from '../../domain/record'
import type { Slide } from '../../domain/types'
import { DeckPageView } from '../slide/DeckPageView'
import { SlideProgressBar } from '../slide/SlideProgressBar'
import { PagePoseProvider, SlideRenderProvider, useSlideRender, type SlideRenderValue } from '../slide/SlideRenderContext'
import { SlideView } from '../slide/SlideView'

/* ------------------------------------------------------------------ *
 * Når noe som synes, er endret
 * ------------------------------------------------------------------ */

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Map && b instanceof Map) {
    return a.size === b.size && [...a].every(([key, value]) => b.has(key) && sameJson(value, b.get(key)))
  }
  return sameJson(a, b)
}

/** Den forrige verdien så lenge den nye sier det samme. */
function useSettled<T>(value: T): T {
  const [settled, setSettled] = useState(value)
  if (settled === value || sameValue(settled, value)) return settled
  setSettled(value)
  return value
}

/**
 * Det miniatyrene leser om dekket. En kommando gir nye kart over nummerering,
 * farger og fremdrift også når de er like, og et nytt objekt her tegner alle
 * miniatyrene på nytt.
 */
export function ThumbRenderScope({ children }: { children: ReactNode }) {
  const render = useSlideRender()
  const theme = useSettled(render.theme)
  const numbering = useSettled(render.numbering)
  const authorYearLabels = useSettled(render.authorYearLabels)
  const sectionColors = useSettled(render.sectionColors)
  const progress = useSettled(render.progress)
  const logo = useSettled(render.logo)
  const value = useMemo(
    (): SlideRenderValue => ({ theme, numbering, authorYearLabels, sectionColors, progress, logo, isStatic: true }),
    [theme, numbering, authorYearLabels, sectionColors, progress, logo],
  )
  return <SlideRenderProvider value={value}>{children}</SlideRenderProvider>
}

/** Feltene på en slide som ikke synes i et bilde av den. Nøkkelbildet som skal vises, oppgis for seg. */
const NOT_PICTURED: ReadonlySet<string> = new Set(['keyframes', 'presentationSteps'])

/**
 * Om to utgaver av en slide ser like ut. Kommandoene lar det som ikke er
 * endret, være de samme objektene, så feltene trenger ikke sammenlignes i dybden.
 */
export function samePictureOf(a: Slide, b: Slide): boolean {
  if (a === b) return true
  const left = a as unknown as Record<string, unknown>
  const right = b as unknown as Record<string, unknown>
  return Object.keys({ ...a, ...b }).every((field) => NOT_PICTURED.has(field) || left[field] === right[field])
}

interface PagePictureProps {
  page: DeckPage
  /** Nøkkelbildet siden vises i. Utelatt: den ordinære utformingen. */
  keyframe?: Keyframe
}

function samePicture(a: PagePictureProps, b: PagePictureProps): boolean {
  const samePage =
    a.page.kind === 'authored-slide' && b.page.kind === 'authored-slide'
      ? samePictureOf(a.page.slide, b.page.slide)
      : sameJson(a.page, b.page)
  // Overgangen inn i nøkkelbildet synes ikke i bildet av det.
  return samePage && !a.keyframe === !b.keyframe && sameJson(a.keyframe?.elements, b.keyframe?.elements)
}

/** En side slik publikum ser den, i sin ordinære utforming eller i et nøkkelbilde. */
export const PagePicture = memo(function PagePicture({ page, keyframe }: PagePictureProps) {
  const slide = page.kind === 'authored-slide' ? page.slide : null
  const pose = useMemo(
    () => (slide && keyframe && canHaveKeyframes(slide) ? { pose: poseOf(slide, keyframe), motion: null } : null),
    [slide, keyframe],
  )
  const picture =
    slide?.kind === 'content' ? (
      <SlideView slide={slide}>
        {/* A thumbnail shows the page, indicator and all — see `DeckPageView`. */}
        <SlideProgressBar pageId={slide.id} />
      </SlideView>
    ) : (
      /* A section, a generated page, or the cover of an interactive slide: the
         same page the audience sees, indicator and all. Nothing here has an
         activation, so the cover's button is drawn inert — a thumbnail can show
         a miniapp and can never start one. */
      <DeckPageView page={page} />
    )
  return pose ? <PagePoseProvider value={pose}>{picture}</PagePoseProvider> : picture
}, samePicture)

/* ------------------------------------------------------------------ *
 * Rammen rundt
 * ------------------------------------------------------------------ */

/** Hvor langt utenfor synsfeltet miniatyrene tegnes, i synsfelt. */
const NEAR_VIEWS = 1

/**
 * Om miniatyren har vært i eller nær synsfeltet. Den første plasseringen måles
 * før noe vises, så listen aldri åpner med tomme rammer. En miniatyr som er
 * tegnet, blir stående: den koster ingenting før noe i den endres.
 */
function useDrawnWhenNear(boxRef: React.RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false)
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box || near) return
    const list = box.closest('.filmstrip__list')
    if (!list || typeof IntersectionObserver === 'undefined') {
      setNear(true)
      return
    }
    const view = list.getBoundingClientRect()
    const { top, bottom } = box.getBoundingClientRect()
    const margin = view.height * NEAR_VIEWS
    if (bottom >= view.top - margin && top <= view.bottom + margin) {
      setNear(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true)
      },
      { root: list, rootMargin: `${NEAR_VIEWS * 100}% 0px` },
    )
    observer.observe(box)
    return () => observer.disconnect()
  }, [boxRef, near])
  return near
}

/**
 * A page drawn at thumbnail size. Every strip entry uses this one box.
 *
 * The page inside is the full 1600 × 900 one, scaled — never a smaller variant
 * of it — so a thumbnail can no more misrepresent a slide in the overview than
 * it can in the strip.
 */
export function Thumb({ width, children }: { width: number; children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const near = useDrawnWhenNear(boxRef)
  // A picture of the page, not a second copy of it: the button it sits in is
  // named by the page, and a screen reader reading every slide's words out of
  // every thumbnail would bury that name. `inert` rather than only hidden, so
  // what the page holds that could take focus — a link in its text — is not a
  // tab stop inside the button either, where Enter would follow the link
  // instead of opening the slide.
  // Kortenes bakgrunnsuskarphet tegnes ikke i miniatyrene (§ 14.3): den koster
  // mest der mange sider står samtidig, og synes knapt i denne størrelsen.
  return (
    <div
      ref={boxRef}
      inert
      data-surface-blur="off"
      style={{
        width: SLIDE_WIDTH,
        height: SLIDE_HEIGHT,
        transform: `scale(${width / SLIDE_WIDTH})`,
        transformOrigin: 'top left',
        pointerEvents: 'none',
      }}
    >
      {near && children}
    </div>
  )
}
