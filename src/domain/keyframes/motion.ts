/**
 * Bevegelsen mellom to nabonøkkelbilder (IMPLEMENTATION_PLAN.md § 24.2 F).
 *
 * `motionPlan` er en ren funksjon av sliden og de to indeksene: den sier hvilke
 * egenskaper som endrer seg, og når og hvordan hver av dem gjør det. Den sier
 * ingenting om piksler. En kantforankring står i sporet med kantens navn, og
 * rendreren løser den med samme `resolvePose` som tilstanden selv.
 *
 * Spilleren leser `totalMs`, rendreren leser sporene, og begge får dem herfra.
 * Dermed er overgangen ferdig samtidig for tilstandsmaskinen og på skjermen.
 */

import type { Slide } from '../types'
import { KEYFRAME_DEFAULT_EASING, KEYFRAME_DEFAULT_MS } from './model'
import { slideKeyframes, slidePoseAt } from './pose'
import type { ElementPose, KeyframeEasing, MotionPlan, PropertyTrack } from './types'

/** Lengste varighet når en overgang spilles baklengs. */
export const BACKWARD_MAX_MS = 300

const BACKWARD_EASING: KeyframeEasing = 'ease-in-out'

/** Ingen bevegelse: målet vises med en gang. */
export const STILL: MotionPlan = Object.freeze({ tracks: [], totalMs: 0 })

const PROPERTIES = ['opacity', 'x', 'y', 'align', 'panel', 'written'] as const satisfies readonly (keyof ElementPose)[]

/**
 * Opasitet og skriving har en grense de aldri kan gå over, og skal aldri gå
 * baklengs. Et forløp som går over målet, erstattes derfor for dem.
 */
function easingFor(property: PropertyTrack['property'], easing: KeyframeEasing): KeyframeEasing {
  return easing === 'spring' && (property === 'opacity' || property === 'written') ? 'ease-out' : easing
}

function planOf(tracks: PropertyTrack[]): MotionPlan {
  if (tracks.length === 0) return STILL
  return { tracks, totalMs: Math.max(...tracks.map((track) => track.delayMs + track.durationMs)) }
}

/** Sporene inn til nøkkelbildet `index` fra det forrige. */
function tracksInto(slide: Slide, index: number): PropertyTrack[] {
  const before = slidePoseAt(slide, index - 1)
  const after = slidePoseAt(slide, index)
  const keyframe = slideKeyframes(slide)[index]
  if (!before || !after || !keyframe) return []
  const tracks: PropertyTrack[] = []
  for (const [elementId, to] of after) {
    const from = before.get(elementId)
    if (!from) continue
    // Elementets egen timing går foran nøkkelbildets, felt for felt.
    const own = keyframe.elements?.[elementId]?.motion
    const delayMs = own?.delayMs ?? 0
    const durationMs = own?.durationMs ?? keyframe.entry?.durationMs ?? KEYFRAME_DEFAULT_MS
    const easing = own?.easing ?? keyframe.entry?.easing ?? KEYFRAME_DEFAULT_EASING
    for (const property of PROPERTIES) {
      if (from[property] === to[property]) continue
      tracks.push({
        elementId,
        property,
        from: from[property],
        to: to[property],
        delayMs,
        durationMs,
        easing: easingFor(property, easing),
      } as PropertyTrack)
    }
  }
  return tracks
}

/** Et spor spilt motsatt vei, uten forsinkelse og aldri langsomt. */
function reversed(track: PropertyTrack): PropertyTrack {
  return {
    ...track,
    from: track.to,
    to: track.from,
    delayMs: 0,
    durationMs: Math.min(track.durationMs, BACKWARD_MAX_MS),
    easing: BACKWARD_EASING,
  } as PropertyTrack
}

/**
 * Bevegelsen fra nøkkelbildet `from` til `to`.
 *
 * Fremover er det overgangen til `to`. Bakover er det overgangen til
 * nøkkelbildet som forlates, spilt baklengs, så en lang skriveeffekt aldri
 * holder foredragsholderen igjen. Alle andre hopp er momentane.
 */
export function motionPlan(slide: Slide, from: number, to: number): MotionPlan {
  if (to === from + 1) return planOf(tracksInto(slide, to))
  if (to === from - 1) return planOf(tracksInto(slide, from).map(reversed))
  return STILL
}
