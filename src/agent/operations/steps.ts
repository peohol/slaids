/**
 * Presentasjonstrinn for agenter (IMPLEMENTATION_PLAN.md § 24.1 C, D og J).
 *
 * Én skriveoperasjon, `set_presentation_steps`, som erstatter hele sekvensen på
 * en innholdsslide atomisk. Det er bevisst den eneste: en agent tenker hele
 * sekvensen på én gang, og én atomisk erstatning gir aldri en halvferdig
 * sekvens mellom to kall. Den er en tynn innpakning over domenekommandoen
 * `setPresentationSteps`, som editoren også bruker, så gyldigheten, lagret
 * form og nye trinn-id-er er de samme.
 *
 * Lesingen står i `inspect_slide` (`presentationStepsView` her), bygget av
 * tilstandsfunksjonene i `domain/presentationSteps.ts`: utgangstilstanden,
 * tilstanden i hvert trinn, beskrivelsene og hvilke mål som finnes. Ingen
 * regel for tilstand, arv eller beskrivelse står her.
 */

import { z } from 'zod'
import { setPresentationSteps } from '../../domain/commands'
import { findContentSlide } from '../../domain/presentation'
import {
  DEFAULT_DIM_OPACITY,
  DIM_OPACITY_MAX,
  DIM_OPACITY_MIN,
  DIM_OPACITY_STEP,
  MAX_PRESENTATION_STEPS,
  STEP_DEFAULT_MS,
  STEP_MAX_MS,
} from '../../domain/presentationSteps'
import { ok } from '../../domain/result'
import { defineOperation, expectedRevisionSchema, presentationIdSchema, slideIdSchema } from '../operation'
import { mutatePresentation } from '../presentation'
import type { AgentResult } from '../types'
import { presentationStepsView, type PresentationStepsView } from './stepsView'

/* ------------------------------------------------------------------ *
 * Skjema
 * ------------------------------------------------------------------ */

const targetIdSchema = z
  .string()
  .min(1)
  .describe(
    'Et mål: `targetId` til et element (kort eller bilde) eller en gruppe fra presentationSteps.targets i inspect_slide. Et element er innholdets id, ikke sonens node-id; en gruppe er id-en til en delt sone.',
  )

const targetsSchema = z.array(targetIdSchema).min(1).describe('Ett eller flere mål, uten duplikater.')

function durationSchema(kinds: string, defaultMs: number) {
  return z
    .number()
    .int()
    .min(0)
    .max(STEP_MAX_MS)
    .optional()
    .describe(`Varighet i millisekunder for ${kinds}, 0–${STEP_MAX_MS}; 0 er momentant. Utelatt gir standarden ${defaultMs} ms.`)
}

const stepActionSchema = z
  .discriminatedUnion('kind', [
    z
      .strictObject({
        kind: z.literal('reveal'),
        targets: targetsSchema,
        durationMs: durationSchema('avdekkingen', STEP_DEFAULT_MS.reveal),
      })
      .describe('Avdekk målene: de toner inn. Et mål som avdekkes før det skjules, er skjult i utgangstilstanden.'),
    z
      .strictObject({
        kind: z.literal('hide'),
        targets: targetsSchema,
        durationMs: durationSchema('skjulingen', STEP_DEFAULT_MS.hide),
      })
      .describe('Skjul målene: de toner ut, men beholder plassen sin i layouten.'),
    z
      .strictObject({
        kind: z.literal('highlight'),
        targets: targetsSchema,
        durationMs: durationSchema('fremhevingen', STEP_DEFAULT_MS.highlight),
        dimOpacity: z
          .number()
          .min(DIM_OPACITY_MIN)
          .max(DIM_OPACITY_MAX)
          .optional()
          .describe(
            `Hvor mye de andre synlige elementene tones ned til, som andel av vanlig opasitet: ${DIM_OPACITY_MIN}–${DIM_OPACITY_MAX} i steg på ${DIM_OPACITY_STEP}. Utelatt gir ${DEFAULT_DIM_OPACITY}.`,
          ),
      })
      .describe(
        'Fremhev målene ved å tone ned alle andre synlige elementer. Erstatter en tidligere fremheving. Viser aldri noe som er skjult.',
      ),
    z
      .strictObject({
        kind: z.literal('clear-highlight'),
        durationMs: durationSchema('opphevingen', STEP_DEFAULT_MS['clear-highlight']),
      })
      .describe('Opphev fremhevingen, så alle synlige elementer får vanlig opasitet igjen.'),
  ])
  .describe('Én handling i trinnet.')

const stepInputSchema = z
  .strictObject({
    id: z
      .string()
      .min(1)
      .optional()
      .describe('Id-en til et trinn som finnes (fra inspect_slide), for å beholde det. Utelatt gir et nytt trinn med ny id.'),
    actions: z
      .array(stepActionSchema)
      .min(1)
      .describe(
        'Handlingene som skjer samtidig når trinnet spilles: høyst én av hver type, aldri både highlight og clear-highlight, og aldri samme mål både avdekket og skjult.',
      ),
  })
  .describe('Ett trykk på «neste» innenfor sliden.')

/* ------------------------------------------------------------------ *
 * set_presentation_steps
 * ------------------------------------------------------------------ */

export interface SetPresentationStepsView {
  presentationId: string
  slideId: string
  revision: string
  /** Sekvensen slik den ble lagret, med beskrivelser og utgangstilstand – det samme inspect_slide viser. */
  presentationSteps: PresentationStepsView
}

export const setPresentationStepsOperation = defineOperation({
  name: 'set_presentation_steps',
  summary:
    'Sett presentasjonstrinnene på en vanlig innholdsslide: en nummerert sekvens der hvert trinn er ett trykk på «neste» under presentasjon, med én eller flere samtidige handlinger – avdekk, skjul, fremhev (tone ned resten) og opphev fremheving. Erstatter hele sekvensen på én gang; tom liste fjerner trinnene. Mål er hele kort, bilder og grupper (delte soner), aldri tekstlinjer, luft eller video – hent targetId-ene fra presentationSteps.targets i inspect_slide. Et element som først avdekkes, er skjult i utgangstilstanden; `initialVisibility` overstyrer det. Trinn endrer aldri layout, fit eller formatering, og PDF og forhåndsvisning uten `step` viser alt innhold. Bruk trinn sparsomt: når publikum ellers leser foran, eller når én del av en kompleks slide skal diskuteres.',
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    slideId: slideIdSchema.describe('Id-en til en vanlig innholdsslide. Inndelinger, miniapper, videoslides og avledede sider har ingen trinn.'),
    steps: z
      .array(stepInputSchema)
      .max(MAX_PRESENTATION_STEPS)
      .describe(`Hele sekvensen i rekkefølge, høyst ${MAX_PRESENTATION_STEPS} trinn. Tom liste fjerner alle trinn (og overstyringene); en tom liste sammen med overstyringer i initialVisibility avvises.`),
    initialVisibility: z
      .record(targetIdSchema, z.enum(['hidden', 'visible']))
      .nullable()
      .optional()
      .describe(
        'Eksplisitt utgangstilstand per mål, for det som skal avvike fra den avledede (først avdekket = skjult, ellers synlig). En overstyring på en gruppe gjelder elementene under den som ikke har sin egen. Utelatt beholder dagens overstyringer; null fjerner dem alle. Kan bare lagres sammen med minst ett trinn: overstyringer med en tom trinnliste avvises med INVALID_STEPS.',
      ),
  }),
  run(context, input): Promise<AgentResult<SetPresentationStepsView>> {
    return mutatePresentation(context, input, (presentation) => {
      const written = setPresentationSteps(presentation, {
        slideId: input.slideId,
        steps: input.steps,
        ...(input.initialVisibility === undefined ? {} : { initialVisibility: input.initialVisibility }),
      })
      if (!written.ok) return written
      const slide = findContentSlide(written.value, input.slideId)!
      return ok({
        presentation: written.value,
        value: {
          presentationId: written.value.id,
          slideId: slide.id,
          presentationSteps: presentationStepsView(slide),
        },
      })
    })
  },
})

export const stepOperations = [setPresentationStepsOperation]
