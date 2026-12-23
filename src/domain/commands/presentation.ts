/**
 * Kommandoene for overganger mellom slides (IMPLEMENTATION_PLAN.md § 24.1) og
 * for når slidene begynner (§ 24.3).
 *
 * Ingen av dem måles mot plass: de endrer verken geometri, fit eller formatering, bare hva publikum ser under presentasjon. Editoren og Agent Core
 * bruker de samme kommandoene, og gyldigheten er den samme funksjonen som
 * valideringen ved innlasting (`transitionRefusal`, `slideStartRefusal`).
 *
 * En innstilling eller verdi lik standard lagres som fravær, og en kommando som
 * ber om tilstanden dokumentet allerede har, svarer med det samme objektet – så
 * ingenting skrives og ingen angresteg lages for en endring som ikke skjedde.
 */

import { findSectionSlide, findSlide, touch, withSlide } from '../presentation'
import { err, ok, type Result } from '../result'
import { slideStartRefusal, storedSlideStart } from '../slideStart'
import { storedTransition, transitionRefusal } from '../transitions'
import type { Presentation, Slide, SlideStart, SlideTransition } from '../types'

function sameTransition(a: SlideTransition | undefined, b: SlideTransition | undefined): boolean {
  return a?.kind === b?.kind && a?.durationMs === b?.durationMs
}

/** Innstillingen i lagret form, eller avvisningen for en som ikke kan lagres. */
function checkedTransition(transition: SlideTransition): Result<SlideTransition> {
  const refusal = transitionRefusal(transition)
  if (refusal) return err('INVALID_TRANSITION', refusal, { transition })
  return ok(storedTransition({ kind: transition.kind, ...(transition.durationMs === undefined ? {} : { durationMs: transition.durationMs }) }))
}

/** `owner` med feltet `key` satt til `value`, eller uten feltet for `undefined`. */
function withField<T extends object, K extends string>(owner: T, key: K, value: object | undefined): T {
  const { [key]: _old, ...rest } = owner as Record<string, unknown>
  return (value ? { ...rest, [key]: value } : rest) as T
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
  return ok(touch(withField(presentation, 'transition', next)))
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
  return ok(withSlide(presentation, withField(section, 'sectionTransition', next)))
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
  return ok(withSlide(presentation, withField<Slide, 'transition'>(slide, 'transition', next)))
}

/** Innstillingen i lagret form, `undefined` for fravær, eller avvisningen. */
function checkedStart(start: SlideStart | null): Result<SlideStart | undefined> {
  if (!start) return ok(undefined)
  const refusal = slideStartRefusal(start)
  return refusal ? err('INVALID_SLIDE_START', refusal, { start }) : ok(storedSlideStart(start))
}

function sameStart(a: SlideStart | undefined, b: SlideStart | undefined): boolean {
  return a?.kind === b?.kind && a?.waitMs === b?.waitMs
}

/** Når slidene begynner, der de ikke har sitt eget valg. `null` og et trykk er det samme her, og lagres som fravær. */
export function setDeckSlideStart(presentation: Presentation, start: SlideStart | null): Result<Presentation> {
  const checked = checkedStart(start?.kind === 'click' && start.waitMs === undefined ? null : start)
  if (!checked.ok) return checked
  if (sameStart(presentation.slideStart, checked.value)) return ok(presentation)
  return ok(touch(withField(presentation, 'slideStart', checked.value)))
}

/** Når én slide begynner, uansett type. `null` fjerner valget, så den følger presentasjonen igjen. */
export function setSlideStart(
  presentation: Presentation,
  slideId: string,
  start: SlideStart | null,
): Result<Presentation> {
  const slide = findSlide(presentation, slideId)
  if (!slide) return err('SLIDE_NOT_FOUND', 'Fant ikke sliden.', { slideId })
  const checked = checkedStart(start)
  if (!checked.ok) return checked
  if (sameStart(slide.start, checked.value)) return ok(presentation)
  return ok(withSlide(presentation, withField<Slide, 'start'>(slide, 'start', checked.value)))
}
