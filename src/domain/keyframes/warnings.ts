/**
 * Varsler om nøkkelbilder som er gyldige, men trolig ikke gjør det forfatteren
 * mente (§ 24.2 M). Et varsel hindrer aldri lagring.
 */

import { GEOMETRY_EPSILON, SLIDE_HEIGHT, SLIDE_WIDTH } from '../constants'
import { collectContent } from '../layout'
import { geometryForDeck } from '../logo'
import { joinNames } from '../nameList'
import type { Presentation, Rect, Slide } from '../types'
import { elementReference, poseChanges } from './describe'
import { canHaveKeyframes, slideElements, type SlideElement } from './elements'
import { shownElement } from './levels'
import { elementFrames, frameGeometry } from './offsets'
import { poseOf, resolvePose, slideKeyframes } from './pose'
import type { ElementId, ResolvedPose, SlidePose } from './types'

export type KeyframeWarningCode = 'never-shown' | 'no-change' | 'change-hidden' | 'covers-video'

export interface KeyframeWarning {
  code: KeyframeWarningCode
  /** Nøkkelbildet varselet gjelder (1 er det første), eller `null` for hele sekvensen. */
  keyframe: number | null
  elementIds: ElementId[]
  /** Ferdig norsk tekst. */
  message: string
}

/** Et nøkkelbilde med de egne verdiene (`pose`) og det som tegnes (`resolved`). */
export interface DrawnKeyframe {
  pose: SlidePose
  resolved: ResolvedPose
}

type FramedDeck = Pick<Presentation, 'theme' | 'slides'>

/** Hvert nøkkelbilde på sliden slik det tegnes, uten måling (§ 24.2 E). */
export function drawnKeyframes(deck: FramedDeck, slide: Slide): DrawnKeyframe[] {
  if (!canHaveKeyframes(slide)) return []
  const keyframes = slideKeyframes(slide)
  if (keyframes.length === 0) return []
  const geometry = frameGeometry(deck.theme, geometryForDeck(deck))
  return keyframes.map((keyframe) => {
    const pose = poseOf(slide, keyframe)
    return { pose, resolved: resolvePose(slide, pose, elementFrames(slide, geometry, pose)) }
  })
}

const isHidden = ({ resolved }: DrawnKeyframe, id: ElementId): boolean => resolved.get(id)!.hidden

/** Elementene over `id`, det øverste først. */
function above(byId: ReadonlyMap<ElementId, SlideElement>, id: ElementId): ElementId[] {
  const parentId = byId.get(id)?.parentId ?? null
  return parentId === null ? [] : [...above(byId, parentId), parentId]
}

/** Det publikum aldri ser. Er helheten aldri synlig, nevnes ikke delene. */
function neverShown(elements: readonly SlideElement[], byId: ReadonlyMap<ElementId, SlideElement>, drawn: readonly DrawnKeyframe[]): ElementId[] {
  const never = new Set(
    elements
      .filter(({ id, kind, empty }) => kind !== 'group' && !empty && drawn.every((at) => isHidden(at, id) || !at.pose.get(id)!.written))
      .map(({ id }) => id),
  )
  const topmost = [...never].filter((id) => !above(byId, id).some((parent) => never.has(parent)))
  return [...new Set(topmost.map((id) => shownElement(byId, id)))]
}

/** Den synlige delen av rammen når den er flyttet dit elementet tegnes. */
function onSlide(frame: Rect, { x, y }: { x: number; y: number }): Rect {
  const left = Math.max(0, frame.x + x)
  const top = Math.max(0, frame.y + y)
  return {
    x: left,
    y: top,
    width: Math.min(SLIDE_WIDTH, frame.x + x + frame.width) - left,
    height: Math.min(SLIDE_HEIGHT, frame.y + y + frame.height) - top,
  }
}

function overlaps(a: Rect, b: Rect): boolean {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return width > GEOMETRY_EPSILON && height > GEOMETRY_EPSILON
}

/**
 * Innholdet som ligger over hver synlige video i nøkkelbildet: det som tegnes
 * etter den og er flyttet inn over den. Skyggen teller ikke, for den kan falle
 * på naboen også i den ordinære utformingen.
 */
function videoCovers(deck: FramedDeck, slide: Slide, elements: readonly SlideElement[]): (at: DrawnKeyframe) => Map<ElementId, ElementId[]> {
  const videos = new Set(slide.kind === 'content' ? collectContent(slide.root).filter(({ kind }) => kind === 'video').map(({ id }) => id) : [])
  if (videos.size === 0 || !canHaveKeyframes(slide)) return () => new Map()
  const geometry = { ...frameGeometry(deck.theme, geometryForDeck(deck)), shadow: { left: 0, right: 0, top: 0, bottom: 0 } }
  const frames = elementFrames(slide, geometry, null)
  const contents = elements.filter(({ kind }) => kind === 'content').map(({ id }) => id)
  return (at) => {
    const visible = contents.filter((id) => !isHidden(at, id))
    const drawnAt = new Map(visible.map((id) => [id, onSlide(frames.get(id)!, at.resolved.get(id)!)]))
    return new Map(
      visible
        .filter((id) => videos.has(id))
        .map((video) => {
          const after = visible.slice(visible.indexOf(video) + 1)
          return [video, after.filter((id) => overlaps(drawnAt.get(id)!, drawnAt.get(video)!))]
        }),
    )
  }
}

/** Varslene for sliden, først de som gjelder hele sekvensen. Tom uten nøkkelbilder. */
export function keyframeWarnings(deck: FramedDeck, slide: Slide): KeyframeWarning[] {
  const drawn = drawnKeyframes(deck, slide)
  if (drawn.length === 0) return []
  const elements = slideElements(slide, deck.theme)
  const byId = new Map(elements.map((element) => [element.id, element]))
  const names = (ids: readonly ElementId[]): string => joinNames([...new Set(ids.map((id) => elementReference(elements, id)))])
  const warnings: KeyframeWarning[] = []
  const warn = (code: KeyframeWarningCode, keyframe: number | null, elementIds: ElementId[], message: string) =>
    warnings.push({ code, keyframe, elementIds, message })

  const never = neverShown(elements, byId, drawn)
  if (never.length > 0) warn('never-shown', null, never, `Publikum ser aldri ${names(never)}.`)

  const coversIn = videoCovers(deck, slide, elements)
  let covered = new Map<ElementId, ElementId[]>()
  drawn.forEach((at, index) => {
    const number = index + 1
    const before = drawn[index - 1]
    if (before) {
      const changes = poseChanges(before.pose, at.pose)
      if (changes.length === 0) warn('no-change', number, [], `Nøkkelbilde ${number} er likt det forrige, så publikum ser ingen endring.`)
      const unseen = (id: ElementId): boolean => isHidden(before, id) && isHidden(at, id)
      const byCause = new Map<ElementId, ElementId[]>()
      for (const { elementId } of changes) {
        const cause = unseen(elementId) ? above(byId, elementId).find(unseen) : undefined
        if (cause !== undefined) byCause.set(cause, [...(byCause.get(cause) ?? []), elementId])
      }
      for (const [cause, ids] of byCause) {
        warn('change-hidden', number, ids, `Nøkkelbilde ${number} endrer ${names(ids)}, men publikum ser det ikke, fordi ${names([cause])} er skjult.`)
      }
    }
    const covers = coversIn(at)
    for (const [video, ids] of covers) {
      // Sies én gang, der dekkingen begynner.
      const started = ids.filter((id) => !covered.get(video)?.includes(id))
      if (started.length > 0) {
        warn('covers-video', number, [...started, video], `I nøkkelbilde ${number} ligger ${names(started)} over videoen ${names([video])}.`)
      }
    }
    covered = covers
  })
  return warnings
}
