/**
 * Avspillingen av nøkkelbilder på en ekte klokke (§ 24.2 G).
 *
 * Reglene står i `keyframePlayback.ts`; denne kroken gir dem hendelsene. Den
 * har høyst én tidtaker, satt fra `nextDeadline`, og kaster den når tilstanden
 * endrer seg eller komponenten forsvinner. Presentasjonsmodus og editorens
 * forhåndsvisning bruker begge denne, så de kan ikke spille ulikt.
 */

import { useCallback, useEffect, useMemo, useReducer } from 'react'
import type { MotionPlan } from '../../domain/keyframes/types'
import type { DeckPage } from '../../domain/pages'
import { prefersReducedMotion } from '../slide/poseMotion'
import {
  nextDeadline,
  NO_STARTS,
  playback,
  playingPlan,
  type Playback,
  type PlaybackEvent,
  type SlideStarts,
} from './keyframePlayback'
import { clampCursor, type CursorMotion, type NavigationCommand, type PresentationCursor } from './presentationCursor'

export interface KeyframePlayback {
  playback: Playback
  /** Markøren, gyldig for sidelisten slik den er nå. */
  cursor: PresentationCursor
  /** Bevegelsen som skal vises nå: det samme objektet så lenge den spilles. */
  plan: MotionPlan | null
  command: (command: NavigationCommand) => void
  /** Scenen melder at sidebyttet `motion` står, og hvor lang en utelatt overgang ville vært. */
  pageSettled: (motion: CursorMotion, skippedMs?: number) => void
  /** Noe på siden spiller (`true`), så neste side venter med å begynne av seg selv (§ 24.3). */
  setBusy: (busy: boolean) => void
}

/**
 * Sidelisten følger med i hver hendelse, så den alltid regnes mot dekket slik
 * det er når den kommer – også når mange kommer raskt etter hverandre.
 */
function reducer(
  state: Playback,
  action: { event: PlaybackEvent; pages: readonly DeckPage[]; starts: SlideStarts },
): Playback {
  return playback(state, action.event, action.pages, action.starts)
}

/**
 * `begin` gir tilstanden avspillingen begynner i (`startPlayback`, `playEntry`)
 * og leses bare når komponenten monteres. `starts` er sidene som begynner av seg
 * selv; uten den venter hver side på et trykk.
 */
export function useKeyframePlayback(
  pages: readonly DeckPage[],
  begin: (now: number) => Playback,
  starts: SlideStarts = NO_STARTS,
): KeyframePlayback {
  const [state, dispatch] = useReducer(reducer, begin, (first) => first(performance.now()))

  const command = useCallback(
    (each: NavigationCommand) =>
      dispatch({
        event: { kind: 'command', command: each, now: performance.now(), reducedMotion: prefersReducedMotion() },
        pages,
        starts,
      }),
    [pages, starts],
  )
  const pageSettled = useCallback(
    (motion: CursorMotion, skippedMs = 0) =>
      dispatch({ event: { kind: 'page-settled', motion, now: performance.now(), skippedMs }, pages, starts }),
    [pages, starts],
  )
  const setBusy = useCallback(
    (busy: boolean) => dispatch({ event: { kind: 'busy', busy, now: performance.now() }, pages, starts }),
    [pages, starts],
  )

  useEffect(() => {
    const deadline = nextDeadline(state)
    if (deadline === null) return
    const timer = window.setTimeout(
      () =>
        dispatch({
          event: { kind: 'clock', deadline, now: performance.now(), reducedMotion: prefersReducedMotion() },
          pages,
          starts,
        }),
      Math.max(0, deadline - performance.now()),
    )
    return () => window.clearTimeout(timer)
  }, [state, pages, starts])

  const cursor = useMemo(() => clampCursor(state.cursor, pages), [state.cursor, pages])
  const plan = useMemo(() => playingPlan(state, pages), [state, pages])
  return { playback: state, cursor, plan, command, pageSettled, setBusy }
}
