/**
 * Avspillingen av nøkkelbilder som én ren tilstandsmaskin
 * (IMPLEMENTATION_PLAN.md § 24.2 G).
 *
 * Spilleren og editorens forhåndsvisning deler den. Den sier hvor publikum er,
 * om en overgang pågår eller en ventetid løper, og om den automatiske
 * videreføringen er stanset. Hvor en kommando fører, avgjør `navigate`.
 *
 * Etter det siste nøkkelbildet på en side kan også den neste siden begynne av
 * seg selv (§ 24.3). Hvilke sider som gjør det, og hvor lenge siden før står,
 * får maskinen utenfra (`SlideStarts`). Så lenge noe spiller på siden – en video
 * eller en miniapp (`busy`) – begynner ikke den ventetiden.
 *
 * Maskinen har ingen klokke. Den som bruker den, setter høyst én tidtaker fra
 * `nextDeadline` og kaster den ved hver ny tilstand. Hendelsen fra tidtakeren
 * bærer fristen den ble satt for, og slideovergangen melder fra med bevegelsen
 * den hørte til. En hendelse fra en tilstand som er forlatt, blir dermed
 * gjenkjent og gjør ingenting, og ingenting legges i kø.
 */

import type { DeckPage } from '../../domain/pages'
import { motionPlan, STILL } from '../../domain/keyframes/motion'
import { slideKeyframes } from '../../domain/keyframes/pose'
import type { Keyframe, MotionPlan } from '../../domain/keyframes/types'
import {
  canAdvance,
  clampCursor,
  navigate,
  NO_MOTION,
  type CursorMotion,
  type NavigationCommand,
  type PresentationCursor,
} from './presentationCursor'

/**
 * `moving` er en overgang mellom to nøkkelbilder når `motion` er et trinn, og
 * mellom to slides når den er et sidebytte. En slideovergang har ingen frist
 * her (`until` er uendelig): den slutter når scenen melder at den er ferdig.
 */
export type PlaybackPhase =
  | { kind: 'rest' }
  | { kind: 'moving'; until: number }
  | { kind: 'waiting'; until: number }

/** Ventetiden i millisekunder per side-id, for sidene som begynner av seg selv. */
export type SlideStarts = ReadonlyMap<string, number>

export const NO_STARTS: SlideStarts = new Map()

export interface Playback {
  cursor: PresentationCursor
  motion: CursorMotion
  phase: PlaybackPhase
  /** Automatisk videreføring er stanset, til foredragsholderen går fremover igjen. */
  held: boolean
  /**
   * Satt når hele sekvensen spilles uten trykk: så lenge vises et nøkkelbilde
   * som ellers venter på klikk. `null` er ordinær avspilling.
   */
  clickWaitMs: number | null
  /** Noe på siden spiller og skal få bli ferdig før neste side begynner av seg selv. */
  busy: boolean
}

/** `now` og fristene er millisekunder på samme klokke (`performance.now()`). */
export type PlaybackEvent =
  | { kind: 'command'; command: NavigationCommand; now: number; reducedMotion?: boolean }
  /** Tidtakeren som ble satt for fristen `deadline`, gikk av. */
  | { kind: 'clock'; deadline: number; now: number; reducedMotion?: boolean }
  /** Slideovergangen for `motion` er ferdig, eller ble aldri spilt; `skippedMs` er tiden den da ville tatt. */
  | { kind: 'page-settled'; motion: CursorMotion; now: number; skippedMs?: number }
  /** En video eller miniapp på siden begynte (`busy`) eller er ferdig. */
  | { kind: 'busy'; busy: boolean; now: number }

const REST: PlaybackPhase = Object.freeze({ kind: 'rest' })

function keyframeAt(pages: readonly DeckPage[], cursor: PresentationCursor): Keyframe | undefined {
  const page = pages[cursor.page]
  return page?.kind === 'authored-slide' ? slideKeyframes(page.slide)[cursor.step] : undefined
}

function planFor(motion: CursorMotion, pages: readonly DeckPage[]): MotionPlan {
  if (motion.kind !== 'step') return STILL
  const page = pages[motion.page]
  return page?.kind === 'authored-slide' ? motionPlan(page.slide, motion.from, motion.to) : STILL
}

/** Om en overgang mellom nøkkelbilder spilles nå. Slideovergangen er scenens. */
function movingKeyframe({ phase, motion }: Playback): boolean {
  return phase.kind === 'moving' && motion.kind === 'step'
}

/** Ventetiden før neste nøkkelbilde eller neste side kommer av seg selv, eller `null` når det ikke skjer. */
function automaticWait(state: Playback, pages: readonly DeckPage[], starts: SlideStarts): number | null {
  if (state.held) return null
  const { page, step } = state.cursor
  const next = keyframeAt(pages, { page, step: step + 1 })
  if (next) return next.entry?.start === 'auto' ? (next.entry.waitMs ?? 0) : state.clickWaitMs
  const nextPage = pages[page + 1]
  return nextPage && !state.busy ? (starts.get(nextPage.id) ?? null) : null
}

/**
 * Bevegelsen er over, og nøkkelbildet står. Først her begynner ventetiden før
 * et automatisk nøkkelbilde eller en automatisk side. `skippedMs` er tiden en utelatt overgang ville
 * tatt; den legges til, så rytmen består ved redusert bevegelse.
 */
function arrived(
  state: Playback,
  pages: readonly DeckPage[],
  starts: SlideStarts,
  now: number,
  skippedMs = 0,
): Playback {
  const wait = automaticWait(state, pages, starts)
  return { ...state, phase: wait === null ? REST : { kind: 'waiting', until: now + skippedMs + wait } }
}

/** Markøren har flyttet seg med `state.motion`: spill bevegelsen, eller vis målet straks. */
function moved(
  state: Playback,
  pages: readonly DeckPage[],
  starts: SlideStarts,
  now: number,
  reducedMotion: boolean,
): Playback {
  const { motion } = state
  if (motion.kind === 'page' && motion.adjacent) return { ...state, phase: { kind: 'moving', until: Infinity } }
  const { totalMs } = planFor(motion, pages)
  if (totalMs === 0 || reducedMotion) return arrived(state, pages, starts, now, totalMs)
  return { ...state, phase: { kind: 'moving', until: now + totalMs } }
}

/**
 * Om en kommando lar den automatiske videreføringen stå stille der den ender:
 * bakover, `End` og et hopp til et bestemt nøkkelbilde.
 */
function holds(command: NavigationCommand): boolean {
  return command === 'prev' || command === 'last' || (typeof command === 'object' && command.step !== undefined)
}

function commanded(
  state: Playback,
  command: NavigationCommand,
  pages: readonly DeckPage[],
  starts: SlideStarts,
  now: number,
  reducedMotion: boolean,
): Playback {
  // Et trykk fremover under en overgang mellom nøkkelbilder fullfører den. Markøren står.
  if (command === 'next' && movingKeyframe(state)) {
    return arrived(state, pages, starts, now)
  }
  const { cursor, motion } = navigate(state.cursor, command, pages)
  const held = holds(command)
  if (motion.kind !== 'none') {
    // Bare «neste» og «forrige» animeres mellom nøkkelbilder, også når et hopp ender hos naboen.
    const next = { ...state, cursor, motion, held }
    const steps = command === 'next' || command === 'prev'
    return motion.kind === 'step' && !steps ? arrived(next, pages, starts, now) : moved(next, pages, starts, now, reducedMotion)
  }
  // Ingen steder å gå. Et hopp hit begynner likevel på nytt, og «forrige» stanser en ventetid.
  if (command === 'next') return state
  if (command === 'prev') return state.held ? state : { ...state, held, phase: REST }
  return arrived({ ...state, motion, held }, pages, starts, now)
}

/**
 * Neste tilstand. Samme objekt når hendelsen ikke endrer noe, så den som
 * tegner, slipper å tegne på nytt.
 */
export function playback(
  state: Playback,
  event: PlaybackEvent,
  pages: readonly DeckPage[],
  starts: SlideStarts = NO_STARTS,
): Playback {
  if (event.kind === 'command') {
    return commanded(state, event.command, pages, starts, event.now, event.reducedMotion ?? false)
  }
  if (event.kind === 'busy') {
    if (state.busy === event.busy) return state
    const next = { ...state, busy: event.busy }
    // Bare ventetiden før neste side avhenger av det; en bevegelse og nøkkelbildene går sin gang.
    const betweenKeyframes = keyframeAt(pages, { ...state.cursor, step: state.cursor.step + 1 }) !== undefined
    return state.phase.kind === 'moving' || betweenKeyframes ? next : arrived(next, pages, starts, event.now)
  }
  if (event.kind === 'page-settled') {
    const { motion, phase } = state
    const current = phase.kind === 'moving' && motion.kind === 'page' && motion === event.motion
    return current ? arrived(state, pages, starts, event.now, event.skippedMs) : state
  }
  if (nextDeadline(state) !== event.deadline) return state
  // Dekket kan ha endret seg siden fristen ble satt.
  const cursor = clampCursor(state.cursor, pages)
  const here = cursor === state.cursor ? state : { ...state, cursor, motion: NO_MOTION }
  if (state.phase.kind === 'moving') return arrived(here, pages, starts, event.now)
  if (automaticWait(here, pages, starts) === null) return { ...here, phase: REST }
  const next = navigate(cursor, 'next', pages)
  return moved({ ...here, ...next }, pages, starts, event.now, event.reducedMotion ?? false)
}

/** Når maskinen vil ha neste `clock`-hendelse, eller `null` når den ikke venter på tiden. */
export function nextDeadline(state: Playback): number | null {
  return state.phase.kind === 'rest' || state.phase.until === Infinity ? null : state.phase.until
}

/**
 * Begynn i et nøkkelbilde, uten animasjon, med automatisk videreføring som
 * normalt: når presentasjonen åpnes, og «Spill fra start» og «Spill herfra» i
 * editoren.
 */
export function startPlayback(
  cursor: PresentationCursor,
  pages: readonly DeckPage[],
  now: number,
  clickWaitMs: number | null = null,
  starts: SlideStarts = NO_STARTS,
): Playback {
  const start: Playback = {
    cursor: clampCursor(cursor, pages),
    motion: NO_MOTION,
    phase: REST,
    held: false,
    clickWaitMs,
    busy: false,
  }
  return arrived(start, pages, starts, now)
}

/**
 * «Vis overgang» i editoren: spill bare overgangen inn til nøkkelbildet, og bli
 * stående der. Det første nøkkelbildet har ingen overgang inn og vises straks.
 */
export function playEntry(
  cursor: PresentationCursor,
  pages: readonly DeckPage[],
  now: number,
  reducedMotion = false,
): Playback {
  const to = clampCursor(cursor, pages)
  const held: Playback = { ...startPlayback(to, pages, now), phase: REST, held: true }
  if (to.step === 0) return held
  const motion: CursorMotion = { kind: 'step', page: to.page, from: to.step - 1, to: to.step }
  return moved({ ...held, motion }, pages, NO_STARTS, now, reducedMotion)
}

/**
 * Bevegelsen rendreren skal vise nå, eller `null` når sliden står stille.
 * Gjelder bare overganger mellom nøkkelbilder; slideovergangen eier scenen.
 */
export function playingPlan(state: Playback, pages: readonly DeckPage[]): MotionPlan | null {
  return movingKeyframe(state) ? planFor(state.motion, pages) : null
}

/** Om «neste» gjør noe: det er et sted å gå, eller en overgang å fullføre. */
export function canGoNext(state: Playback, pages: readonly DeckPage[]): boolean {
  return movingKeyframe(state) || canAdvance(state.cursor, pages)
}
