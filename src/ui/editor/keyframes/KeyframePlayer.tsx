/**
 * Forhåndsvisningen av nøkkelbilder på scenen (§ 24.2 G og J): den samme
 * avspilleren som i presentasjonsmodus, på bare denne sliden.
 *
 * Tegner ingenting selv. Den monteres på nytt for hver avspilling, gir scenen
 * tilstanden og bevegelsen, og sier fra når det er ingenting igjen å spille.
 */

import { useEffect, useLayoutEffect, useMemo } from 'react'
import type { KeyframedSlide } from '../../../domain/keyframes/elements'
import { slideKeyframes } from '../../../domain/keyframes/pose'
import type { MotionPlan } from '../../../domain/keyframes/types'
import type { DeckPage } from '../../../domain/pages'
import { playEntry, startPlayback, type Playback } from '../../present/keyframePlayback'
import type { NavigationCommand } from '../../present/presentationCursor'
import { useKeyframePlayback } from '../../present/useKeyframePlayback'
import { prefersReducedMotion } from '../../slide/poseMotion'
import { useKeyframeWorkspace, type KeyframePreview } from './keyframeWorkspaceStore'

/** Hvor lenge et nøkkelbilde som ellers venter på et trykk, står når alt spilles av seg selv. */
export const UNATTENDED_WAIT_MS = 800
/** Hvor lenge det siste nøkkelbildet står før scenen går tilbake til redigering. */
export const END_HOLD_MS = 700

export interface PlayerFrame {
  /** Avspillingen det gjelder. */
  run: number
  index: number
  plan: MotionPlan | null
  /** Det siste nøkkelbildet står, så «neste» er slutten. */
  finished: boolean
  command: (command: NavigationCommand) => void
}

export function KeyframePlayer({
  slide,
  preview,
  index,
  run,
  onFrame,
}: {
  slide: KeyframedSlide
  preview: KeyframePreview
  /** Nøkkelbildet som redigeres. */
  index: number
  run: number
  onFrame: (frame: PlayerFrame) => void
}) {
  const reach = useKeyframeWorkspace((state) => state.reach)
  const stop = useKeyframeWorkspace((state) => state.stop)
  const pages = useMemo((): DeckPage[] => [{ kind: 'authored-slide', id: slide.id, slide }], [slide])
  const { playback, cursor, plan, command } = useKeyframePlayback(pages, (now): Playback => {
    if (preview === 'transition') return playEntry({ page: 0, step: index }, pages, now, prefersReducedMotion())
    const step = preview === 'from-here' ? index : 0
    return startPlayback({ page: 0, step }, pages, now, preview === 'unattended' ? UNATTENDED_WAIT_MS : null)
  })
  const { step } = cursor
  const keyframes = slideKeyframes(slide)
  const rests = playback.phase.kind === 'rest'
  const finished = rests && step >= keyframes.length - 1

  useLayoutEffect(() => onFrame({ run, index: step, plan, finished, command }), [onFrame, run, step, plan, finished, command])
  const keyframeId = keyframes[step]?.id
  useEffect(() => {
    if (keyframeId !== undefined) reach(keyframeId)
  }, [reach, keyframeId])

  // Overgangen og en sekvens som gikk av seg selv, er over når de er framme.
  // Spilles sekvensen med trykk, blir den stående til den stoppes.
  const over = preview === 'transition' ? rests : preview === 'unattended' && finished
  useEffect(() => {
    if (!over) return
    const timer = window.setTimeout(() => stop(), END_HOLD_MS)
    return () => window.clearTimeout(timer)
  }, [over, stop])
  return null
}
