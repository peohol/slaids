/**
 * Presentasjonstrinnene på en innholdsslide, slik en agent leser dem
 * (IMPLEMENTATION_PLAN.md § 24.1 J).
 *
 * Alt her er lest av de rene funksjonene i `domain/presentationSteps.ts`, de
 * samme som editoren og spilleren bruker: utgangstilstanden, tilstanden i et
 * trinn, beskrivelsene, navnene på målene og varslene. Ingen regel står her.
 */

import {
  DEFAULT_DIM_OPACITY,
  STEP_DEFAULT_MS,
  describeStep,
  elementLabel,
  initialVisibility,
  stepCount,
  stepStateAt,
  stepTargetIndex,
  stepWarnings,
  type ElementStepState,
  type InitialVisibilitySource,
  type StepWarning,
} from '../../domain/presentationSteps'
import { z } from 'zod'
import type {
  ContentSlide,
  LayoutNode,
  Presentation,
  Slide,
  StepAction,
  StepInitialVisibility,
  ZoneContentKind,
} from '../../domain/types'
import { agentErr, agentOk, type AgentResult } from '../types'

/**
 * Et trinnummer en lesing kan be om: 0 er utgangstilstanden, 1…N trinnene.
 * Valgfritt; uten det leses og tegnes sliden med alt innhold.
 */
export const presentationStepSchema = z.number().int().min(0).optional()

/**
 * Trinnet, eller nei: bare en innholdsslide har trinn, og bare 0…antall
 * trinn finnes. Det samme svaret for inspect_slide og render_slide_preview.
 */
export function checkedStep(presentation: Presentation, slide: Slide, step: number): AgentResult<number> {
  const count = stepCount(slide)
  if (slide.kind === 'content' && step <= count) return agentOk(step)
  return agentErr(
    'STEP_NOT_FOUND',
    slide.kind === 'content'
      ? `Sliden har ${count} presentasjonstrinn; step må være fra 0 (utgangstilstanden) til ${count}.`
      : 'Bare vanlige innholdsslides har presentasjonstrinn.',
    { presentationId: presentation.id, slideId: slide.id, step, stepCount: count },
  )
}

/** En handling med varighet og nedtoning fylt ut, i den formen set_presentation_steps tar. */
export type StepActionView =
  | { kind: 'reveal' | 'hide' | 'highlight'; targets: string[]; durationMs: number; dimOpacity?: number }
  | { kind: 'clear-highlight'; durationMs: number }

export interface StepView {
  stepId: string
  /** 1 for første trinn; 0 er utgangstilstanden. */
  number: number
  /** Automatisk beskrivelse, den samme editoren viser. */
  description: string
  actions: StepActionView[]
}

/** Hvordan et element står i ett trinn. */
export type ElementStateName = 'visible' | 'hidden' | 'dimmed' | 'focused'

export interface ElementStateView {
  targetId: string
  label: string
  state: ElementStateName
  /** 0 skjult, nedtoningen når nedtonet, ellers 1. */
  opacity: number
}

export interface InitialElementView {
  targetId: string
  label: string
  visibility: StepInitialVisibility
  /** `element`/`group`: overstyrt på elementet eller en gruppe over det; `derived`: avledet av første synlighetshandling. */
  source: InitialVisibilitySource
}

export interface StepTargetsView {
  /** Kort og bilder i lesefølge. `targetId` er innholdets id; `nodeId` er sonen det står i nå. */
  elements: { targetId: string; nodeId: string; contentKind: ZoneContentKind; label: string }[]
  /** Delte soner. `targetId` er sonens node-id; en gruppe treffer elementene under den når trinnet spilles. */
  groups: { targetId: string; label: string; elementIds: string[] }[]
}

export interface PresentationStepsView {
  stepCount: number
  steps: StepView[]
  /** Overstyringene slik de er lagret (`initialVisibility` i set_presentation_steps). */
  initialVisibility: Record<string, StepInitialVisibility>
  /** Utgangstilstanden (trinn 0) beskrevet, f.eks. «Utgangstilstand: «Metode» skjult». */
  initialDescription: string
  /** Utgangstilstanden (trinn 0) per element. */
  initialState: InitialElementView[]
  targets: StepTargetsView
  /**
   * Trolige feil som ikke avvises: et element som aldri vises, fremheving av
   * bare skjulte elementer, avdekking av noe synlig, skjuling av noe skjult.
   * `step` er 1-basert, `null` for hele sekvensen.
   */
  warnings: StepWarning[]
  /** Bare når et trinn er bedt om: tilstanden per element i det trinnet. */
  state?: { step: number; elements: ElementStateView[] }
}

function actionView(action: StepAction): StepActionView {
  const durationMs = action.durationMs ?? STEP_DEFAULT_MS[action.kind]
  if (action.kind === 'clear-highlight') return { kind: action.kind, durationMs }
  return {
    kind: action.kind,
    targets: [...action.targets],
    durationMs,
    ...(action.kind === 'highlight' ? { dimOpacity: action.dimOpacity ?? DEFAULT_DIM_OPACITY } : {}),
  }
}

function stateName(state: ElementStepState): ElementStateName {
  if (!state.visible) return 'hidden'
  if (state.focused) return 'focused'
  return state.dimmed ? 'dimmed' : 'visible'
}

/** Sonen hvert element står i nå, og typen, fra én gjennomgang av treet. */
function elementPlaces(root: LayoutNode): Map<string, { nodeId: string; contentKind: ZoneContentKind }> {
  const places = new Map<string, { nodeId: string; contentKind: ZoneContentKind }>()
  const visit = (node: LayoutNode): void => {
    if (node.kind === 'split') node.children.forEach(visit)
    else if (node.content) places.set(node.content.id, { nodeId: node.id, contentKind: node.content.kind })
  }
  visit(root)
  return places
}

/**
 * Trinnene på en innholdsslide. `step` (0…stepCount) legger til tilstanden i
 * det trinnet; den som ber om et trinn utenfor, har allerede fått nei.
 */
export function presentationStepsView(slide: ContentSlide, step?: number): PresentationStepsView {
  const steps = slide.presentationSteps?.steps ?? []
  const index = stepTargetIndex(slide)
  const places = elementPlaces(slide.root)
  const initial = initialVisibility(slide)
  return {
    stepCount: stepCount(slide),
    steps: steps.map((each, at) => ({
      stepId: each.id,
      number: at + 1,
      description: describeStep(slide, at + 1),
      actions: each.actions.map(actionView),
    })),
    initialVisibility: { ...(slide.presentationSteps?.initialVisibility ?? {}) },
    initialDescription: describeStep(slide, 0),
    initialState: index.elements.map((targetId) => {
      const entry = initial.get(targetId)
      return {
        targetId,
        label: elementLabel(slide, targetId),
        visibility: entry?.visible === false ? 'hidden' : 'visible',
        source: entry?.source ?? 'derived',
      }
    }),
    targets: {
      elements: index.elements.map((targetId) => ({
        targetId,
        ...places.get(targetId)!,
        label: elementLabel(slide, targetId),
      })),
      groups: [...index.groups].map(([targetId, elementIds]) => ({
        targetId,
        label: elementLabel(slide, targetId),
        elementIds: [...elementIds],
      })),
    },
    warnings: stepWarnings(slide),
    ...(step === undefined ? {} : { state: { step, elements: stateView(slide, step) } }),
  }
}

function stateView(slide: ContentSlide, step: number): ElementStateView[] {
  const state = stepStateAt(slide, step)
  return stepTargetIndex(slide).elements.map((targetId) => {
    const element = state.get(targetId)
    return {
      targetId,
      label: elementLabel(slide, targetId),
      state: element ? stateName(element) : 'visible',
      opacity: element?.opacity ?? 1,
    }
  })
}
