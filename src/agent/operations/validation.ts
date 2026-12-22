/**
 * Read-only validation.
 *
 * `IMPLEMENTATION_PLAN.md` §44 is explicit that these never repair anything.
 * That is not caution, it is the whole point: an agent that asks "is this
 * right?" and gets back "it is now" has learned nothing about what it built,
 * and a validator that quietly edits is a mutation with a misleading name.
 *
 * A successful mutation is also not a substitute for asking. Every command
 * checks what *it* changes; nothing checks the deck as a whole, and some
 * problems only exist between operations — a file deleted after a zone was
 * pointed at it, a reference removed while a slide still cited it, an imported
 * document that arrived overflowing. That is what these two answer.
 *
 * The checks themselves live in `domain/validation.ts`, so the editor can ask
 * the same questions and get the same answers.
 *
 * Both reports carry a second list. `issues` is what is *wrong* — a broken
 * invariant, and `valid` is whether there are any. `advice` is what is legal
 * and probably not meant (see `domain/designAdvice.ts`), and it deliberately
 * does not touch `valid`: a composition an agent chose on purpose must not
 * leave it with a deck that can never come back clean, and a defect it did not
 * choose must not be invisible because the document happens to parse. Advice is
 * a finding, so it is answered before delivery — the self-check in
 * `agent/design.ts` asks the same question of every text zone.
 */

import { z } from 'zod'
import {
  findPresentationAdvice,
  findSlideAdvice,
  type DesignAdvice,
} from '../../domain/designAdvice'
import { fillWarningExplanations, fillWarnings, type FillWarning } from '../../domain/fillWarnings'
import { findPresentationIssues, findSlideIssues, type InvariantIssue } from '../../domain/validation'
import { findSlide } from '../../domain/presentation'
import { keyframeWarnings, type KeyframeWarning } from '../../domain/keyframes/warnings'
import { stepWarnings, type StepWarning } from '../../domain/presentationSteps'
import { presentationRevision } from '../../domain/revision'
import type { Presentation } from '../../domain/types'
import { defineOperation, presentationIdSchema, slideIdSchema } from '../operation'
import { loadPresentation, structuralOptions } from '../presentation'
import { agentErr, agentOk, type AgentResult } from '../types'

export interface ValidationReport {
  presentationId: string
  /** The reading this report describes, usable as `expectedRevision`. */
  revision: string
  slideId?: string
  /** Whether the document breaks nothing. Design advice does not make it false. */
  valid: boolean
  issues: InvariantIssue[]
  /** Legal, but probably not what was meant. Answer these before delivering. */
  advice: DesignAdvice[]
  /**
   * Flatene der verken svart eller hvit tekst får nok kontrast – det editoren
   * viser som kontrastmerket «Lav kontrast» (§ 14.1, § 14.3). Lovlig, så det
   * gjør ikke `valid` false, men det er et lesbarhetsfunn som skal besvares.
   */
  contrast: SlideContrast[]
  /**
   * Presentasjonstrinn som trolig ikke gjør det som var ment (§ 24.1 C) – det
   * editoren varsler om: et element som aldri vises, fremheving av bare skjulte
   * elementer, avdekking av noe som er synlig og skjuling av noe som er skjult.
   * Lovlig, så det gjør ikke `valid` false, men skal besvares før levering.
   */
  steps: SlideStepWarnings[]
  /**
   * Nøkkelbilder som trolig ikke gjør det som var ment (§ 24.2 M): innhold som
   * aldri vises, et nøkkelbilde likt det forrige, en endring på noe som er
   * skjult av et element over det, og innhold som ligger over en video. Lovlig,
   * så det gjør ikke `valid` false, men skal besvares før levering.
   */
  keyframes: SlideKeyframeWarnings[]
}

export interface SlideKeyframeWarnings {
  slideId: string
  warnings: KeyframeWarning[]
}

/** Nøkkelbildevarslene for slidene, bare de som har noen. En slide med trinn har `steps` i stedet. */
function keyframeFindings(presentation: Presentation, slideIds: readonly string[]): SlideKeyframeWarnings[] {
  return slideIds.flatMap((slideId) => {
    const slide = findSlide(presentation, slideId)
    const warnings = slide && 'keyframes' in slide ? keyframeWarnings(presentation, slide) : []
    return warnings.length ? [{ slideId, warnings }] : []
  })
}

export interface SlideStepWarnings {
  slideId: string
  warnings: StepWarning[]
}

/** Trinnvarslene for slidene, bare de som har noen. */
function stepFindings(presentation: Presentation, slideIds: readonly string[]): SlideStepWarnings[] {
  return slideIds.flatMap((slideId) => {
    const slide = findSlide(presentation, slideId)
    const warnings = slide ? stepWarnings(slide) : []
    return warnings.length ? [{ slideId, warnings }] : []
  })
}

export interface SlideContrast {
  slideId: string
  /** Hvilke flater: background, accent, card, cardTitle, heading, caption, translucentCard, translucentCardTitle, translucentAccent (tittelpiller), translucentHeading (aksentpiller). */
  surfaces: FillWarning[]
  /** Hva det betyr og hva som hjelper, som i editoren. */
  explanations: string[]
}

/** Kontrastfunnene for slidene, bare de som har noen. */
function contrastFindings(presentation: Presentation, slideIds: readonly string[]): SlideContrast[] {
  return slideIds.flatMap((slideId) => {
    const surfaces = fillWarnings(presentation, slideId)
    return surfaces.length ? [{ slideId, surfaces, explanations: fillWarningExplanations(surfaces) }] : []
  })
}

const CONTRAST_HINT =
  ' `contrast` lister flatene der verken svart eller hvit tekst får nok kontrast – en gradient som går fra lyst til mørkt, eller et gjennomsiktig kort over en urolig bakgrunn. Det er lovlig og gjør ikke `valid` false, men skal rettes før levering: en roligere gradient eller høyere opacity.' +
  ' `steps` lister presentasjonstrinn som trolig ikke virker som ment, for eksempel et element som aldri vises; også det er lovlig, men skal rettes.' +
  ' `keyframes` sier det samme om nøkkelbilder: innhold som aldri vises, et nøkkelbilde likt det forrige, en endring publikum ikke ser, eller noe som dekker en video.'

export const validateSlideOperation = defineOperation({
  name: 'validate_slide',
  summary:
    'Sjekk én slide mot domenets regler: struktur, geometri, innhold som ikke får plass, manglende filer og ugyldige referanser. Svaret har i tillegg `advice`: komposisjonsmønstre som er lovlige, men sjelden det du mente. De gjør ikke sliden ugyldig, og skal likevel besvares før levering.' +
    CONTRAST_HINT +
    ' Endrer ingenting.',
  mutates: false,
  scopes: ['presentations:read'],
  input: z.strictObject({ presentationId: presentationIdSchema, slideId: slideIdSchema }),
  async run(context, input): Promise<AgentResult<ValidationReport>> {
    const loaded = await loadPresentation(context, input.presentationId)
    if (!loaded.ok) return loaded

    const presentation = loaded.value
    const slide = findSlide(presentation, input.slideId)
    if (!slide) {
      return agentErr('SLIDE_NOT_FOUND', 'Fant ikke sliden.', {
        presentationId: presentation.id,
        slideId: input.slideId,
      })
    }

    // The same fit checkers the commands run under, so "does it fit" does not
    // get one answer when writing and another when checking.
    const issues = findSlideIssues(presentation, slide, structuralOptions(context))
    return agentOk({
      presentationId: presentation.id,
      revision: presentationRevision(presentation),
      slideId: slide.id,
      valid: issues.length === 0,
      issues,
      advice: findSlideAdvice(slide),
      contrast: contrastFindings(presentation, [slide.id]),
      steps: stepFindings(presentation, [slide.id]),
      keyframes: keyframeFindings(presentation, [slide.id]),
    })
  },
})

export const validatePresentationOperation = defineOperation({
  name: 'validate_presentation',
  summary:
    'Sjekk hele presentasjonen: lagret form, alle slides og innholdet som ligger i sandkassen. Svaret har i tillegg `advice`: komposisjonsmønstre som er lovlige, men sjelden det du mente. De gjør ikke presentasjonen ugyldig, og skal likevel besvares før levering.' +
    CONTRAST_HINT +
    ' Endrer ingenting.',
  mutates: false,
  scopes: ['presentations:read'],
  input: z.strictObject({ presentationId: presentationIdSchema }),
  async run(context, input): Promise<AgentResult<ValidationReport>> {
    const loaded = await loadPresentation(context, input.presentationId)
    if (!loaded.ok) return loaded

    const issues = findPresentationIssues(loaded.value, structuralOptions(context))
    return agentOk({
      presentationId: loaded.value.id,
      revision: presentationRevision(loaded.value),
      valid: issues.length === 0,
      issues,
      advice: findPresentationAdvice(loaded.value),
      contrast: contrastFindings(
        loaded.value,
        loaded.value.slides.map((slide) => slide.id),
      ),
      steps: stepFindings(
        loaded.value,
        loaded.value.slides.map((slide) => slide.id),
      ),
      keyframes: keyframeFindings(
        loaded.value,
        loaded.value.slides.map((slide) => slide.id),
      ),
    })
  },
})

export const validationOperations = [validateSlideOperation, validatePresentationOperation]
