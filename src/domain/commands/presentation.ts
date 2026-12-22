/**
 * Kommandoene for overganger mellom slides og presentasjonstrinn
 * (IMPLEMENTATION_PLAN.md § 24.1).
 *
 * Ingen av dem måles mot plass: overganger og trinn endrer verken geometri,
 * fit eller formatering, bare hva publikum ser under presentasjon. Editoren og
 * Agent Core bruker de samme kommandoene, og gyldigheten er de samme
 * funksjonene som valideringen ved innlasting (`transitionRefusal`,
 * `presentationStepsRefusal`).
 *
 * En innstilling eller verdi lik standard lagres som fravær, og en kommando som
 * ber om tilstanden dokumentet allerede har, svarer med det samme objektet – så
 * ingenting skrives og ingen angresteg lages for en endring som ikke skjedde.
 */

import { newStepId } from '../ids'
import { findSectionSlide, findSlide, touch, withSlide } from '../presentation'
import { err, ok, type Refusal, type Result } from '../result'
import {
  presentationStepsRefusal,
  storedPresentationSteps,
  withPresentationSteps,
  type StepsRefusal,
} from '../stepIntegrity'
import { storedTransition, transitionRefusal } from '../transitions'
import type {
  ContentSlide,
  Presentation,
  PresentationStep,
  PresentationSteps,
  Slide,
  SlideTransition,
  StepAction,
  StepInitialVisibility,
  StepTargetId,
} from '../types'
import { contentSlide } from './internal'

/* ------------------------------------------------------------------ *
 * Overganger
 * ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ *
 * Presentasjonstrinn
 * ------------------------------------------------------------------ */

/** Et trinn slik en kaller oppgir det: uten id får det en ny. */
export interface PresentationStepInput {
  id?: string
  actions: StepAction[]
}

export interface SetPresentationStepsInput {
  slideId: string
  /** Hele sekvensen i rekkefølge. Tom liste fjerner trinnene. */
  steps: PresentationStepInput[]
  /**
   * Utelatt beholder dagens overstyringer; `null` fjerner dem alle. Kan bare
   * oppgis sammen med minst ett trinn (ellers `INVALID_STEPS`).
   */
  initialVisibility?: Record<StepTargetId, StepInitialVisibility> | null
}

function stepsRefused(slideId: string, refusal: StepsRefusal): Refusal {
  const { message, ...where } = refusal
  return err('INVALID_STEPS', message, { slideId, ...where })
}

function stepsOf(slide: ContentSlide): PresentationStep[] {
  return slide.presentationSteps?.steps ?? []
}

/**
 * Erstatt hele sekvensen på en innholdsslide, atomisk.
 *
 * Kjernen alle trinnkommandoene går gjennom: oppgitte trinn-id-er beholdes,
 * nye får id; standardverdier fjernes; og sekvensen må bestå
 * `presentationStepsRefusal` mot sliden slik den er nå.
 */
export function setPresentationSteps(
  presentation: Presentation,
  input: SetPresentationStepsInput,
): Result<Presentation> {
  const found = contentSlide(presentation, input.slideId)
  if (!found.ok) return found
  const slide = found.value
  if (slide.keyframes) {
    return stepsRefused(input.slideId, { message: 'Sliden har nøkkelbilder, som erstatter presentasjonstrinnene. Rediger dem i stedet.' })
  }
  const initialVisibility =
    input.initialVisibility === undefined
      ? slide.presentationSteps?.initialVisibility
      : (input.initialVisibility ?? undefined)
  const requested: PresentationSteps = {
    steps: input.steps.map((step) => ({ id: step.id ?? newStepId(), actions: step.actions })),
    ...(initialVisibility ? { initialVisibility } : {}),
  }
  // Verdiene slik de ble oppgitt, før lagringsformen runder eller fjerner noe:
  // en ugyldig nedtoning skal avvises, ikke stille bli standard (samme regel som
  // ved innlasting).
  if (requested.steps.length > 0) {
    const refusal = presentationStepsRefusal(slide, requested)
    if (refusal) return stepsRefused(input.slideId, refusal)
  } else if (input.initialVisibility && Object.keys(input.initialVisibility).length > 0) {
    // Uten trinn lagres ingen sekvens, og dermed heller ingen utgangstilstand:
    // en oppgitt overstyring ville ellers forsvinne uten at kalleren får vite det.
    return stepsRefused(input.slideId, { message: 'Utgangstilstanden kan bare lagres sammen med minst ett trinn.' })
  }
  const steps = storedPresentationSteps(requested)
  if (sameSteps(slide.presentationSteps, steps)) return ok(presentation)
  return ok(withSlide(presentation, withPresentationSteps(slide, steps)))
}

function sameSteps(a: PresentationSteps | undefined, b: PresentationSteps | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

/** Sekvensen med `edit` gjort på trinnlisten, gjennom `setPresentationSteps`. */
function editSteps(
  presentation: Presentation,
  slideId: string,
  edit: (steps: PresentationStep[], slide: ContentSlide) => Result<PresentationStepInput[]>,
): Result<Presentation> {
  const found = contentSlide(presentation, slideId)
  if (!found.ok) return found
  const edited = edit([...stepsOf(found.value)], found.value)
  if (!edited.ok) return edited
  return setPresentationSteps(presentation, { slideId, steps: edited.value })
}

function stepIndexOf(steps: readonly PresentationStep[], slideId: string, stepId: string): Result<number> {
  const index = steps.findIndex((step) => step.id === stepId)
  return index < 0 ? err('STEP_NOT_FOUND', 'Fant ikke trinnet.', { slideId, stepId }) : ok(index)
}

/** Et nytt trinn på plass `index` i listen (utelatt: sist). */
export function insertPresentationStep(
  presentation: Presentation,
  input: { slideId: string; index?: number; actions: StepAction[]; id?: string },
): Result<Presentation> {
  return editSteps(presentation, input.slideId, (steps) => {
    const at = input.index ?? steps.length
    if (!Number.isInteger(at) || at < 0 || at > steps.length) {
      return err('INVALID_ARGUMENT', 'Ugyldig plass for trinnet.', { slideId: input.slideId, index: input.index })
    }
    steps.splice(at, 0, { id: input.id ?? newStepId(), actions: input.actions })
    return ok(steps)
  })
}

/** Handlingene i ett trinn, erstattet. */
export function setPresentationStepActions(
  presentation: Presentation,
  input: { slideId: string; stepId: string; actions: StepAction[] },
): Result<Presentation> {
  return editSteps(presentation, input.slideId, (steps) => {
    const at = stepIndexOf(steps, input.slideId, input.stepId)
    if (!at.ok) return at
    steps[at.value] = { id: input.stepId, actions: input.actions }
    return ok(steps)
  })
}

/** En kopi av trinnet rett etter det, med ny id. */
export function duplicatePresentationStep(
  presentation: Presentation,
  input: { slideId: string; stepId: string },
): Result<Presentation> {
  return editSteps(presentation, input.slideId, (steps) => {
    const at = stepIndexOf(steps, input.slideId, input.stepId)
    if (!at.ok) return at
    steps.splice(at.value + 1, 0, { id: newStepId(), actions: structuredClone(steps[at.value].actions) })
    return ok(steps)
  })
}

export function deletePresentationStep(
  presentation: Presentation,
  input: { slideId: string; stepId: string },
): Result<Presentation> {
  return editSteps(presentation, input.slideId, (steps) => {
    const at = stepIndexOf(steps, input.slideId, input.stepId)
    if (!at.ok) return at
    steps.splice(at.value, 1)
    return ok(steps)
  })
}

/** Trinnet flyttet til plass `index` i listen slik den blir. */
export function movePresentationStep(
  presentation: Presentation,
  input: { slideId: string; stepId: string; index: number },
): Result<Presentation> {
  return editSteps(presentation, input.slideId, (steps) => {
    const at = stepIndexOf(steps, input.slideId, input.stepId)
    if (!at.ok) return at
    if (!Number.isInteger(input.index) || input.index < 0 || input.index >= steps.length) {
      return err('INVALID_ARGUMENT', 'Ugyldig plass for trinnet.', { slideId: input.slideId, index: input.index })
    }
    const [moved] = steps.splice(at.value, 1)
    steps.splice(input.index, 0, moved)
    return ok(steps)
  })
}

/**
 * Overstyr utgangstilstanden for ett mål, eller gå tilbake til den avledede
 * (`null`). Bare en slide med trinn har en utgangstilstand å overstyre.
 */
export function setStepInitialVisibility(
  presentation: Presentation,
  input: { slideId: string; targetId: StepTargetId; visibility: StepInitialVisibility | null },
): Result<Presentation> {
  const found = contentSlide(presentation, input.slideId)
  if (!found.ok) return found
  const current = found.value.presentationSteps
  if (!current) {
    return err('INVALID_STEPS', 'Sliden har ingen presentasjonstrinn.', { slideId: input.slideId })
  }
  const { [input.targetId]: _old, ...rest } = current.initialVisibility ?? {}
  const initialVisibility = input.visibility ? { ...rest, [input.targetId]: input.visibility } : rest
  return setPresentationSteps(presentation, {
    slideId: input.slideId,
    steps: current.steps,
    initialVisibility: Object.keys(initialVisibility).length > 0 ? initialVisibility : null,
  })
}
