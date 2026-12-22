/**
 * Kommandoene for overganger mellom slides (IMPLEMENTATION_PLAN.md § 24.1).
 *
 * Ingen av dem måles mot plass: overganger endrer verken geometri, fit eller
 * formatering, bare hva publikum ser under presentasjon. Editoren og Agent Core
 * bruker de samme kommandoene, og gyldigheten er den samme funksjonen som
 * valideringen ved innlasting (`transitionRefusal`).
 *
 * En innstilling eller verdi lik standard lagres som fravær, og en kommando som
 * ber om tilstanden dokumentet allerede har, svarer med det samme objektet – så
 * ingenting skrives og ingen angresteg lages for en endring som ikke skjedde.
 */

import { findSectionSlide, findSlide, touch, withSlide } from '../presentation'
import { err, ok, type Result } from '../result'
import { storedTransition, transitionRefusal } from '../transitions'
import type { Presentation, Slide, SlideTransition } from '../types'

function sameTransition(a: SlideTransition | undefined, b: SlideTransition | undefined): boolean {
  return a?.kind === b?.kind && a?.durationMs === b?.durationMs
}

/** Innstillingen i lagret form, eller avvisningen for en som ikke kan lagres. */
function checkedTransition(transition: SlideTransition): Result<SlideTransition> {
  const refusal = transitionRefusal(transition)
  if (refusal) return err('INVALID_TRANSITION', refusal, { transition })
  return ok(storedTransition({ kind: transition.kind, ...(transition.durationMs === undefined ? {} : { durationMs: transition.durationMs }) }))
}

/** `owner` med feltet `key` satt til `transition`, eller uten feltet for `undefined`. */
function withTransitionField<T extends object, K extends string>(
  owner: T,
  key: K,
  transition: SlideTransition | undefined,
): T {
  const { [key]: _old, ...rest } = owner as Record<string, unknown>
  return (transition ? { ...rest, [key]: transition } : rest) as T
}

/**
 * Presentasjonens standardovergang. `null` – og `none`, som betyr det samme
 * her – lagres som fravær: ingen overgang, slik alle dekk var før valget fantes.
 */
export function setDeckTransition(presentation: Presentation, transition: SlideTransition | null): Result<Presentation> {
  let next: SlideTransition | undefined
  if (transition) {
    const checked = checkedTransition(transition)
    if (!checked.ok) return checked
    next = checked.value.kind === 'none' ? undefined : checked.value
  }
  if (sameTransition(presentation.transition, next)) return ok(presentation)
  return ok(touch(withTransitionField(presentation, 'transition', next)))
}

/**
 * Overgangen for en inndeling og sidene fram til neste inndeling. `null`
 * fjerner overstyringen, så de arver presentasjonens igjen.
 */
export function setSectionTransition(
  presentation: Presentation,
  sectionId: string,
  transition: SlideTransition | null,
): Result<Presentation> {
  const section = findSectionSlide(presentation, sectionId)
  if (!section) {
    return findSlide(presentation, sectionId)
      ? err('NOT_A_SECTION_SLIDE', 'Bare en inndeling kan ha en overgang for sine slides.', { slideId: sectionId })
      : err('SLIDE_NOT_FOUND', 'Fant ikke sliden.', { slideId: sectionId })
  }
  let next: SlideTransition | undefined
  if (transition) {
    const checked = checkedTransition(transition)
    if (!checked.ok) return checked
    next = checked.value
  }
  if (sameTransition(section.sectionTransition, next)) return ok(presentation)
  return ok(withSlide(presentation, withTransitionField(section, 'sectionTransition', next)))
}

/**
 * Overgangen inn til én slide, uansett type. `null` fjerner overstyringen, så
 * sliden arver inndelingens eller presentasjonens igjen.
 */
export function setSlideTransition(
  presentation: Presentation,
  slideId: string,
  transition: SlideTransition | null,
): Result<Presentation> {
  const slide = findSlide(presentation, slideId)
  if (!slide) return err('SLIDE_NOT_FOUND', 'Fant ikke sliden.', { slideId })
  let next: SlideTransition | undefined
  if (transition) {
    const checked = checkedTransition(transition)
    if (!checked.ok) return checked
    next = checked.value
  }
  if (sameTransition(slide.transition, next)) return ok(presentation)
  return ok(withSlide(presentation, withTransitionField<Slide, 'transition'>(slide, 'transition', next)))
}
