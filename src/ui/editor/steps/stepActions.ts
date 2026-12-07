/**
 * Hvordan arbeidsflaten bygger den nye handlingslisten for ett trinn før den
 * gis til `setPresentationStepActions`. Bare sammensetting av data: om listen
 * er gyldig, avgjør kommandoens validering (§ 24.1 A), og varighet og
 * nedtoning lik standard fjernes der.
 */

import type { StepAction } from '../../../domain/types'

export type StepActionKind = StepAction['kind']

/** Handlingstypene i den rekkefølgen de vises og lagres. */
export const STEP_ACTION_KINDS = ['reveal', 'hide', 'highlight', 'clear-highlight'] as const satisfies readonly StepActionKind[]

/** En handling av typen `kind` med disse målene (ingen mål for `clear-highlight`). */
export function actionOf(kind: StepActionKind, targets: readonly string[]): StepAction {
  return kind === 'clear-highlight' ? { kind } : { kind, targets: [...new Set(targets)] }
}

function ordered(actions: readonly StepAction[]): StepAction[] {
  return STEP_ACTION_KINDS.flatMap((kind) => actions.filter((action) => action.kind === kind))
}

/**
 * Slå en handlingstype på (med `targets`) eller av. Fremheving og oppheving
 * utelukker hverandre, så å slå på den ene tar den andre bort.
 */
export function toggleAction(
  actions: readonly StepAction[],
  kind: StepActionKind,
  on: boolean,
  targets: readonly string[] = [],
): StepAction[] {
  const opposite = kind === 'highlight' ? 'clear-highlight' : kind === 'clear-highlight' ? 'highlight' : null
  const rest = actions.filter((action) => action.kind !== kind && (!on || action.kind !== opposite))
  return on ? ordered([...rest, actionOf(kind, targets)]) : rest
}

/** Endre den ene handlingen av typen `kind`. */
export function patchAction(
  actions: readonly StepAction[],
  kind: StepActionKind,
  patch: (action: StepAction) => StepAction,
): StepAction[] {
  return actions.map((action) => (action.kind === kind ? patch(action) : action))
}

/** Sett målene til handlingen av typen `kind` (ikke `clear-highlight`). */
export function withTargets(actions: readonly StepAction[], kind: StepActionKind, targets: readonly string[]): StepAction[] {
  return patchAction(actions, kind, (action) =>
    action.kind === 'clear-highlight' ? action : { ...action, targets: [...new Set(targets)] },
  )
}

/** Sett varigheten; kommandoen fjerner den igjen om den er lik standarden. */
export function withDuration(actions: readonly StepAction[], kind: StepActionKind, durationMs: number): StepAction[] {
  return patchAction(actions, kind, (action) => ({ ...action, durationMs }))
}

/** Sett nedtoningen for fremhevingen; kommandoen fjerner den om den er lik standarden. */
export function withDim(actions: readonly StepAction[], dimOpacity: number): StepAction[] {
  return patchAction(actions, 'highlight', (action) => (action.kind === 'highlight' ? { ...action, dimOpacity } : action))
}

/** Målene til handlingen av typen `kind` i trinnet, eller ingen. */
export function targetsOf(actions: readonly StepAction[], kind: StepActionKind): readonly string[] {
  const action = actions.find((candidate) => candidate.kind === kind)
  return action && action.kind !== 'clear-highlight' ? action.targets : []
}
