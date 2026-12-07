/**
 * Overganger mellom slides for agenter (IMPLEMENTATION_PLAN.md § 24.1 B og J).
 *
 * Én skriveoperasjon, `set_transition`, for alle tre nivåene i arven –
 * presentasjonen, en inndeling og én slide – som en tynn innpakning over de
 * samme domenekommandoene editoren bruker (`setDeckTransition`,
 * `setSectionTransition`, `setSlideTransition`). Lesingen står i
 * `inspect_slide` og `get_presentation`, bygget av `transitionView` og
 * `transitionSettingView` her, med oppløsningen fra `domain/transitions.ts`.
 * Ingen regel om lagring, standard eller arv står her.
 */

import { z } from 'zod'
import { setDeckTransition, setSectionTransition, setSlideTransition } from '../../domain/commands'
import { TRANSITION_DEFAULT_MS, TRANSITION_KINDS, TRANSITION_MAX_MS, TRANSITION_MIN_MS } from '../../domain/constants'
import { ok } from '../../domain/result'
import {
  slideTransitionLevels,
  transitionDuration,
  type ResolvedTransition,
  type TransitionLevel,
  type TransitionSource,
} from '../../domain/transitions'
import type { Presentation, SlideTransition, SlideTransitionKind } from '../../domain/types'
import { defineOperation, expectedRevisionSchema, presentationIdSchema, slideIdSchema } from '../operation'
import { mutatePresentation } from '../presentation'
import { agentErr, type AgentResult } from '../types'

/* ------------------------------------------------------------------ *
 * Lesing
 * ------------------------------------------------------------------ */

/**
 * En overgangsinnstilling slik en agent leser den: typen og varigheten den
 * virker med. Varigheten er alltid utfylt (typens standard når ingen er valgt,
 * 0 for `none`), så agenten slipper å kjenne standardtabellen; sendes den
 * tilbake uendret, lagres den likevel som standard.
 */
export interface TransitionSettingView {
  kind: SlideTransitionKind
  durationMs: number
}

export function transitionSettingView(transition: SlideTransition): TransitionSettingView {
  return { kind: transition.kind, durationMs: transitionDuration(transition) }
}

/** En virksom overgang og hvor den kommer fra. */
export interface EffectiveTransitionView extends TransitionSettingView {
  /** `slide` (sidens egen), `section` (inndelingens), `deck` (presentasjonens) eller `default` (ingen er valgt). */
  source: TransitionSource
  /** Inndelingen overgangen er arvet fra, når `source` er `section`. */
  sectionId?: string
}

function effectiveView(resolved: ResolvedTransition): EffectiveTransitionView {
  return {
    ...transitionSettingView(resolved.transition),
    source: resolved.source,
    ...(resolved.sectionId === undefined ? {} : { sectionId: resolved.sectionId }),
  }
}

/**
 * Ett nivå i arven: det som er valgt der (`own`, `null` = arver) og hva som
 * faktisk gjelder (`effective`).
 */
export interface TransitionView {
  own: TransitionSettingView | null
  effective: EffectiveTransitionView
}

function levelView(level: TransitionLevel): TransitionView {
  return {
    own: level.own ? transitionSettingView(level.own) : null,
    effective: effectiveView(level.effective),
  }
}

/**
 * Overgangen inn til en forfattet slide, slik `inspect_slide` viser den. `null`
 * bare for en id som ikke er en forfattet slide i dekket.
 */
export function transitionView(presentation: Presentation, slideId: string): TransitionView | null {
  const levels = slideTransitionLevels(presentation, slideId)
  return levels ? levelView(levels.slide) : null
}

/** Presentasjonens standardovergang, slik `get_presentation` viser den. */
export function deckTransitionView(presentation: Presentation): TransitionSettingView {
  return transitionSettingView(presentation.transition ?? { kind: 'none' })
}

/* ------------------------------------------------------------------ *
 * set_transition
 * ------------------------------------------------------------------ */

const TRANSITION_SCOPES = ['deck', 'section', 'slide'] as const
type TransitionScope = (typeof TRANSITION_SCOPES)[number]

const animatedDefaults = Object.entries(TRANSITION_DEFAULT_MS)
  .map(([kind, ms]) => `${kind} ${ms} ms`)
  .join(', ')

export const transitionSettingSchema = z
  .strictObject({
    kind: z
      .enum(TRANSITION_KINDS)
      .describe(
        '`none` skifter momentant. `crossfade` toner den nye sliden inn over den gamle. `fade-through` toner ut til presentasjonsflatens mørke bakgrunn og inn igjen (halve tiden hver vei).',
      ),
    durationMs: z
      .number()
      .int()
      .min(TRANSITION_MIN_MS)
      .max(TRANSITION_MAX_MS)
      .optional()
      .describe(
        `Varighet i millisekunder for crossfade og fade-through, ${TRANSITION_MIN_MS}–${TRANSITION_MAX_MS}. Utelatt gir standarden (${animatedDefaults}). Aldri med none.`,
      ),
  })
  .describe('En overgangsinnstilling.')

export interface SetTransitionView extends TransitionView {
  presentationId: string
  scope: TransitionScope
  /** Sliden eller inndelingen innstillingen ble satt på; mangler for `deck`. */
  slideId?: string
  revision: string
}

export const setTransitionOperation = defineOperation({
  name: 'set_transition',
  summary:
    'Velg overgangen mellom slides på ett av tre nivåer: hele presentasjonen (`deck`), en inndeling og slidene fram til neste inndeling (`section`), eller én slide (`slide`). Nærmeste nivå vinner: slide → inndeling → presentasjon → ingen. En slides overgang gjelder inn til den når man blar fremover; bakover spilles den samme motsatt vei. `transition: null` fjerner valget på nivået, så det arver igjen (for presentasjonen betyr det ingen overgang). Overgangen blir momentan likevel når en av slidene har video, og med redusert bevegelse. Endrer aldri layout eller fit. inspect_slide viser hva som gjelder og hvor det kommer fra.',
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    scope: z
      .enum(TRANSITION_SCOPES)
      .describe('`deck` = presentasjonens standard, `section` = en inndeling og slidene etter den, `slide` = overgangen inn til én slide.'),
    slideId: slideIdSchema
      .optional()
      .describe('Påkrevd for `section` (inndelingens slide-id, forsiden inkludert) og `slide`. Utelates for `deck`.'),
    transition: transitionSettingSchema
      .nullable()
      .describe('Innstillingen, eller null for å fjerne valget på dette nivået og arve igjen.'),
  }),
  run(context, input): Promise<AgentResult<SetTransitionView>> {
    const { scope, slideId } = input
    if (scope === 'deck' ? slideId !== undefined : slideId === undefined) {
      return Promise.resolve(
        agentErr(
          'INVALID_INPUT',
          scope === 'deck' ? 'slideId skal utelates når scope er deck.' : `slideId er påkrevd når scope er ${scope}.`,
          { scope, ...(slideId === undefined ? {} : { slideId }) },
        ),
      )
    }
    return mutatePresentation(context, input, (presentation) => {
      const written =
        scope === 'deck'
          ? setDeckTransition(presentation, input.transition)
          : scope === 'section'
            ? setSectionTransition(presentation, slideId!, input.transition)
            : setSlideTransition(presentation, slideId!, input.transition)
      if (!written.ok) return written
      // Nivået som ble satt, lest av den samme arven inspect_slide viser. For
      // presentasjonen og en inndeling leses det gjennom inndelingen selv.
      const levels = slideTransitionLevels(written.value, slideId ?? written.value.slides[0].id)!
      return ok({
        presentation: written.value,
        value: {
          presentationId: written.value.id,
          scope,
          ...(slideId === undefined ? {} : { slideId }),
          ...levelView(levels[scope]),
        },
      })
    })
  },
})

export const transitionOperations = [setTransitionOperation]
