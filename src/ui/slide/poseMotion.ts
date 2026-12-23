/**
 * Bevegelsen inn til et nøkkelbilde, som et lag over den ferdige tilstanden
 * (§ 24.2 H).
 *
 * DOM-en står i måltilstanden hele tiden. Hvert spor i planen er én av
 * nettleserens egne animasjoner (Web Animations) på boksen til elementet, fra
 * den gamle verdien til den som alt står der. Å fullføre eller avbryte er å
 * fjerne animasjonene. React tegner ingenting mens den går.
 *
 *  - **Opasitet** animeres i egenskapen til nivået sitt (`elementPose.ts`), så
 *    nivåer med ulik varighet ganges riktig i hvert øyeblikk. Egenskapene må
 *    være registrert som tall for at nettleseren skal kunne interpolere dem.
 *  - **Forskyvning** legges til boksens egen `translate` som avstanden som
 *    gjenstår. Avstandene fra en gruppe og fra elementet selv legges sammen av
 *    nettleseren, også når de har ulik varighet.
 *  - **Tittelpanelet** i et kort går opp og ned med én egenskap på boksen, som
 *    stilarket regner plass, beskjæring, hjørner og skygge ut av.
 *  - **Justering** er en forskyvning av tittelen, og for en slidepille også av
 *    formen (`titleMotion.ts`).
 *  - **Skriving** er en beskjæring av teksten, ett steg per tegn
 *    (`textWriting.ts`).
 *
 * Kommer det en ny plan mens en spiller – «forrige» midt i en overgang –
 * begynner den der elementene faktisk er, så ingenting hopper. Det den nye ikke
 * rører, går den siste biten til målet sitt samtidig.
 */

import { trackEasingCss, trackProgress } from '../../domain/keyframes/easing'
import { slideElements, type KeyframedSlide } from '../../domain/keyframes/elements'
import type { Offset } from '../../domain/keyframes/offsets'
import { hiddenInPlace } from '../../domain/keyframes/pose'
import type { ElementId, MotionPlan, PropertyTrack, ResolvedPose, SlidePose } from '../../domain/keyframes/types'
import type { TextAlign } from '../../domain/types'
import { PANEL_PROPERTY, levelProperty, poseBoxes, writtenText, type PoseBox } from './elementPose'
import type { TitleShapes } from './slideTitleShape'
import { measureWriting, writingClips, writingKeyframes } from './textWriting'
import { alignMix, cardTitleMoves, slideTitleMoves } from './titleMotion'

/** Tilstanden bevegelsen begynner i: `pose` med startverdien i hvert spor. */
export function poseBefore(pose: SlidePose, motion: MotionPlan): SlidePose {
  const before = new Map(pose)
  for (const { elementId, property, from } of motion.tracks) {
    const own = before.get(elementId)
    if (own) before.set(elementId, { ...own, [property]: from })
  }
  return before
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

/** Om nettleseren kan bruke `linear(…)` som kurve. */
function knowsLinearStops(): boolean {
  return window.CSS?.supports?.('animation-timing-function', 'linear(0, 1)') === true
}

const registered = new Set<string>()

/** Gjør egenskapen til et tall nettleseren kan interpolere. Én gang per navn og side. */
function registerFactor(name: string): void {
  if (registered.has(name)) return
  registered.add(name)
  try {
    CSS.registerProperty({ name, syntax: '<number>', inherits: true, initialValue: '1' })
  } catch {
    // Alt registrert, eller en nettleser uten støtte: da skifter opasiteten uten å tones.
  }
}

function elementsById(root: ParentNode): Map<ElementId, HTMLElement> {
  return new Map([...root.querySelectorAll<HTMLElement>('[data-element-id]')].map((element) => [element.dataset.elementId!, element]))
}

/**
 * Det ytterste nivået som flytter boksen langs aksen. Et element som er
 * forankret til en slidekant, blir stående der når en gruppe over det flyttes.
 * `ownMove` er elementene som har en egen bevegelse, og derfor følger den.
 */
function outermostMover(box: PoseBox, pose: SlidePose, axis: 'x' | 'y', ownMove: (id: ElementId) => boolean): number {
  const anchored = (id: ElementId): boolean => typeof pose.get(id)?.[axis] === 'string' && !ownMove(id)
  return Math.max(0, box.levels.findLastIndex(anchored))
}

/** Alt en bevegelse på sliden regnes ut av. `from` og `to` er samlede verdier i hver ende. */
export interface MotionScene {
  slide: KeyframedSlide
  /** Nøkkelbildet det beveges til. */
  pose: SlidePose
  motion: MotionPlan
  from: ResolvedPose
  to: ResolvedPose
  /** Formen slidetittelen har i hver justering, eller `null` uten slidetittel. */
  titleShapes: TitleShapes | null
}

/** Det et spor beveger, som tall: ett for de fleste, tre for en justering (`AlignMix`). */
type Values = readonly number[]

type PropertyValue = PropertyTrack['from'] | null

/** Et spor med endene som tall. */
interface Segment {
  track: PropertyTrack
  from: Values
  to: Values
}

const segmentKey = ({ elementId, property }: PropertyTrack): string => `${property} ${elementId}`

/** Et spor som ble avbrutt: verdien det stod i, og hvor lenge det skulle vart til. */
interface Interrupted {
  track: PropertyTrack
  value: Values
  remainingMs: number
}

interface Playing {
  slideId: string
  motion: MotionPlan
  segments: Segment[]
  animations: Animation[]
  /** Det en avbrutt bevegelse holdt på med da denne tok over. */
  start: ReadonlyMap<string, Interrupted>
}

const AT_REST: ReadonlyMap<string, Interrupted> = new Map()

/**
 * Det en avbrutt bevegelse ikke rakk, og som den nye ikke har noe spor for. Det
 * går rolig resten av veien, og er framme senest når den nye er ferdig.
 */
function leftovers(motion: MotionPlan, start: ReadonlyMap<string, Interrupted>, target: (track: PropertyTrack) => Values): Segment[] {
  const planned = new Set(motion.tracks.map(segmentKey))
  return [...start].flatMap(([key, { track, value, remainingMs }]): Segment[] => {
    if (planned.has(key) || remainingMs <= 0) return []
    const rest = { delayMs: 0, durationMs: Math.min(remainingMs, motion.totalMs), easing: 'ease-out' } as const
    return [{ track: { ...track, ...rest }, from: value, to: target(track) }]
  })
}

/** Bevegelsen på én tegnet slide. Høyst én spiller om gangen. */
export class PoseMotionLayer {
  private playing: Playing | null = null
  private readonly root: HTMLElement

  constructor(root: HTMLElement) {
    this.root = root
  }

  /**
   * Spill `scene.motion`. Den samme planen igjen – fordi en tittel er målt på
   * nytt – fortsetter der den var.
   */
  play(scene: MotionScene): void {
    const before = this.playing
    const continues = before?.motion === scene.motion
    const elapsed = continues ? this.elapsed() : 0
    const start = continues ? before.start : before?.slideId === scene.slide.id ? this.shown() : AT_REST
    this.stop()
    if (typeof this.root.animate !== 'function' || prefersReducedMotion()) return

    const elements = new Map(slideElements(scene.slide).map((element) => [element.id, element]))
    const parents = new Map([...elements].map(([id, { parentId }]) => [id, parentId]))
    const own = (pose: ResolvedPose, id: ElementId, axis: 'x' | 'y'): number => {
      const parent = parents.get(id) ?? null
      return (pose.get(id)?.[axis] ?? 0) - ((parent !== null && pose.get(parent)?.[axis]) || 0)
    }
    /** Verdien til egenskapen som tall. `resolved` er de samlede forskyvningene i den samme enden. */
    const numbers = ({ property, elementId }: PropertyTrack, value: PropertyValue, resolved: ResolvedPose): Values => {
      switch (property) {
        case 'opacity':
          return [Number(value ?? 1)]
        case 'x':
        case 'y':
          return [own(resolved, elementId, property)]
        case 'panel':
          return [value === 'down' ? 0 : 1]
        case 'align':
          return alignMix((value as TextAlign | null) ?? elements.get(elementId)?.ordinaryAlign ?? 'center')
        case 'written':
          return [value === false ? 0 : 1]
      }
    }
    const planned = scene.motion.tracks.map((track): Segment => ({
      track,
      from: start.get(segmentKey(track))?.value ?? numbers(track, track.from, scene.from),
      to: numbers(track, track.to, scene.to),
    }))
    const target = (track: PropertyTrack) => numbers(track, scene.pose.get(track.elementId)?.[track.property] ?? null, scene.to)
    const segments = [...planned, ...leftovers(scene.motion, start, target)]
    const animations = [...this.moves(scene, segments), ...this.holds(scene, segments, parents)]
    // Alle er laget i samme bilde og får derfor samme starttid.
    if (elapsed > 0) for (const animation of animations) animation.currentTime = elapsed
    this.playing = { slideId: scene.slide.id, motion: scene.motion, segments, animations, start }
  }

  /** Legg alt på plass i måltilstanden. */
  stop(): void {
    for (const animation of this.playing?.animations ?? []) animation.cancel()
    this.playing = null
  }

  private elapsed(): number {
    // En animasjon som er ferdig, står på sluttiden sin, så den lengste har den riktige.
    return Math.max(0, ...(this.playing?.animations ?? []).map(({ currentTime }) => Number(currentTime ?? 0)))
  }

  /** Hver egenskap i bevegelsen, slik den tegnes akkurat nå. */
  private shown(): ReadonlyMap<string, Interrupted> {
    const elapsed = this.elapsed()
    const linearStops = knowsLinearStops()
    return new Map(
      (this.playing?.segments ?? []).map(({ track, from, to }) => {
        const time = elapsed - track.delayMs
        const progress = track.durationMs > 0 ? trackProgress(track, time / track.durationMs, linearStops) : time >= 0 ? 1 : 0
        return [segmentKey(track), { track, value: from.map((value, index) => value + (to[index] - value) * progress), remainingMs: track.durationMs - time }]
      }),
    )
  }

  /** Én animasjon per spor og boks det gjelder. En gruppe gjelder alle boksene i den. */
  private moves(scene: MotionScene, segments: readonly Segment[]): Animation[] {
    const { slide, pose } = scene
    const elements = elementsById(this.root)
    const boxes = [...poseBoxes(slide).values()]
    const moving = new Set(segments.map(({ track }) => segmentKey(track)))
    return segments.flatMap(({ track, from, to }): Animation[] => {
      const { property, elementId } = track
      const animate = (element: HTMLElement, keyframes: Keyframe[], composite: CompositeOperation): Animation =>
        element.animate(keyframes, {
          delay: track.delayMs,
          duration: track.durationMs,
          easing: trackEasingCss(track, knowsLinearStops()),
          fill: 'backwards',
          composite,
        })
      if (property === 'align') {
        const title = elements.get(elementId)
        if (!title) return []
        const moves = title.matches('.card-header') ? cardTitleMoves(title, from, to) : slideTitleMoves(title, scene.titleShapes, from, to)
        return moves.map(({ element, keyframes, composite }) => animate(element, keyframes, composite))
      }
      if (property === 'written') {
        const text = writtenText(elements.get(elementId))
        const keyframes = text ? writingKeyframes(writingClips(measureWriting(text)), from[0], to[0]) : []
        return text && keyframes.length > 0 ? [animate(text, keyframes, 'replace')] : []
      }
      return boxes.flatMap((box) => {
        const element = elements.get(box.id)
        const level = box.levels.indexOf(elementId)
        const part = box.parts.get(elementId)
        if (!element || (level < 0 && part === undefined)) return []
        if (property === 'x' || property === 'y') {
          if (level < outermostMover(box, pose, property, (id) => moving.has(`${property} ${id}`))) return []
          const remaining = from[0] - to[0]
          return [
            animate(element, [{ translate: property === 'x' ? `${remaining}px 0px` : `0px ${remaining}px` }, { translate: '0px 0px' }], 'add'),
          ]
        }
        const name = property === 'panel' ? PANEL_PROPERTY : (part ?? levelProperty(level))
        registerFactor(name)
        return [animate(element, [{ [name]: from[0] }, { [name]: to[0] }], 'replace')]
      })
    })
  }

  /** Det som er skjult i målet, tegnes til bevegelsen er ferdig. */
  private holds(
    { motion, to }: MotionScene,
    segments: readonly Segment[],
    parents: ReadonlyMap<ElementId, ElementId | null>,
  ): Animation[] {
    const moved = new Set(segments.map(({ track }) => track.elementId))
    const moves = (id: ElementId | null): boolean => id !== null && (moved.has(id) || moves(parents.get(id) ?? null))
    return [...elementsById(this.root)]
      .filter(([id]) => to.get(id)?.hidden && moves(id))
      .map(([, element]) => element.animate({ visibility: ['visible', 'visible'] }, { duration: motion.totalMs, fill: 'backwards' }))
  }
}

/* ------------------------------------------------------------------ *
 * Direkte flytting
 * ------------------------------------------------------------------ */

/** Flyttingen av hver boks under et drag. Den første er forskyvningen, resten viser delene i den. */
const live = new WeakMap<HTMLElement, Animation[]>()

/**
 * Flytt et element på den tegnede sliden mens det dras: `offset` er avstanden
 * fra der nøkkelbildet `pose` setter det, i slidens px. En gruppe flytter alt i
 * den, utenom det som er forankret til en slidekant. Det som er skjult bare
 * fordi det står utenfor sliden, tegnes mens det dras.
 *
 * Verken React, dokumentet eller innholdstilpasningen merker noe. `null` setter
 * elementet tilbake; kall den etter at kommandoen med den nye forskyvningen er
 * utført, i samme hendelse, så ingenting blinker.
 */
export function setLiveOffset(
  root: HTMLElement,
  slide: KeyframedSlide,
  pose: SlidePose,
  id: ElementId,
  offset: Offset | null,
): void {
  const elements = elementsById(root)
  for (const box of poseBoxes(slide).values()) {
    const element = elements.get(box.id)
    const level = box.levels.indexOf(id)
    if (!element || level < 0) continue
    const current = live.get(element)
    if (!offset) {
      current?.forEach((animation) => animation.cancel())
      live.delete(element)
      continue
    }
    const along = (axis: 'x' | 'y'): number => (level < outermostMover(box, pose, axis, (other) => other === id) ? 0 : offset[axis])
    const moved = [{ translate: `${along('x')}px ${along('y')}px`, offset: 0 }]
    if (current) {
      ;(current[0].effect as KeyframeEffect).setKeyframes(moved)
      continue
    }
    const hold = (target: HTMLElement, keyframes: Keyframe[], composite: CompositeOperation): Animation => {
      const animation = target.animate(keyframes, { duration: 1, composite, fill: 'both' })
      animation.pause()
      return animation
    }
    const staysHidden = hiddenInPlace(slide, pose)
    const outside = [box.id, ...box.parts.keys()].flatMap((part) => {
      const drawn = elements.get(part)
      return drawn?.dataset.elementState === 'hidden' && !staysHidden.has(part) ? [drawn] : []
    })
    live.set(element, [
      hold(element, moved, 'add'),
      ...outside.map((part) => hold(part, [{ visibility: 'visible', offset: 0 }], 'replace')),
    ])
  }
}
