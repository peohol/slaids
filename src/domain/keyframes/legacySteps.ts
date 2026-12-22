/**
 * Presentasjonstrinn fra før v33, gjort om til nøkkelbilder (§ 24.2 L).
 *
 * Trinnene finnes bare her, som rådata migreringen leser: en rekke trykk der
 * hvert trinn avdekker, skjuler eller fremhever elementer og grupper av dem.
 * Utgangstilstanden blir det første nøkkelbildet og hvert trinn ett til, med
 * opasiteten hvert element hadde der. Deterministisk: Samme slide gir samme
 * id-er og samme verdier hver gang.
 *
 * Reglene er de trinnene ble spilt av med:
 *
 *  - Et mål er et element (innholdets id) eller en gruppe (delingsnoden), som
 *    står for elementene under den. Et mål som ikke finnes, ses bort fra, og et
 *    trinn uten noe å gjøre finnes ikke.
 *  - Avdekkes og skjules et element i samme trinn, gjelder det nærmeste målet:
 *    elementet selv, ellers den innerste gruppen.
 *  - Et element er skjult fra start når det første som skjer med det, er at det
 *    avdekkes. En egen utgangstilstand på det, eller på nærmeste gruppe, vinner.
 *  - En fremheving toner ned de andre så lenge noe av det fremhevede er synlig.
 */

import { z } from 'zod'
import { isRecord } from '../record'
import { keyframeOf, storedElementState, storedEntry } from './model'
import type { ElementId, ElementState, Keyframe } from './types'

/* ------------------------------------------------------------------ *
 * Rådata
 * ------------------------------------------------------------------ */

const targetsSchema = z.array(z.string())
const durationSchema = z.number().optional()

const legacyStepsSchema = z.object({
  steps: z.array(
    z.object({
      id: z.string(),
      actions: z.array(
        z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('reveal'), targets: targetsSchema, durationMs: durationSchema }),
          z.object({ kind: z.literal('hide'), targets: targetsSchema, durationMs: durationSchema }),
          z.object({ kind: z.literal('highlight'), targets: targetsSchema, durationMs: durationSchema, dimOpacity: z.number().optional() }),
          z.object({ kind: z.literal('clear-highlight'), durationMs: durationSchema }),
        ]),
      ),
    }),
  ),
  initialVisibility: z.record(z.string(), z.enum(['hidden', 'visible'])).optional(),
})

export type LegacySteps = z.input<typeof legacyStepsSchema>
type LegacyStep = z.output<typeof legacyStepsSchema>['steps'][number]
type LegacyAction = LegacyStep['actions'][number]

/** Innholdstypene som kunne være mål. */
const ELEMENT_KINDS: ReadonlySet<unknown> = new Set(['container', 'untitled-card', 'titled-card', 'image', 'titled-image-card'])

/** Verdiene som ikke ble lagret når de var standard. */
const DEFAULT_MS: Readonly<Record<LegacyAction['kind'], number>> = { reveal: 150, hide: 150, highlight: 200, 'clear-highlight': 200 }
const DEFAULT_DIM_OPACITY = 0.3

/* ------------------------------------------------------------------ *
 * Mål
 * ------------------------------------------------------------------ */

const SELF = Number.POSITIVE_INFINITY

/** Hva hvert element dekkes av, i lesefølge: seg selv og gruppene over det, med hvor nært hvert mål er. */
type Targets = ReadonlyMap<ElementId, ReadonlyMap<string, number>>

/** Målene på sliden: elementene, og id-ene til alt som finnes – også en gruppe det ikke står noe i. */
function targetsOf(root: unknown): { targets: Targets; known: ReadonlySet<string> } {
  const targets = new Map<ElementId, ReadonlyMap<string, number>>()
  const known = new Set<string>()
  const visit = (node: unknown, groups: readonly string[]): void => {
    if (!isRecord(node)) return
    if (Array.isArray(node.children)) {
      known.add(String(node.id))
      for (const child of node.children) visit(child, [...groups, String(node.id)])
      return
    }
    const { content } = node
    if (!isRecord(content) || !ELEMENT_KINDS.has(content.kind)) return
    const id = String(content.id)
    known.add(id)
    targets.set(id, new Map([...groups.map((group, depth): [string, number] => [group, depth]), [id, SELF]]))
  }
  visit(root, [])
  return { targets, known }
}

/** Det nærmeste av målene som dekker elementet, eller `null`. */
function closest(covering: ReadonlyMap<string, number>, targets: readonly string[]): number | null {
  const distances = targets.flatMap((target) => covering.get(target) ?? [])
  return distances.length > 0 ? Math.max(...distances) : null
}

/* ------------------------------------------------------------------ *
 * Tilstand
 * ------------------------------------------------------------------ */

type VisibilityAction = Extract<LegacyAction, { kind: 'reveal' | 'hide' }>

/** Avdekkingen eller skjulingen som gjelder for hvert element trinnet treffer. Står det likt, vinner avdekkingen. */
function visibilityChanges(step: LegacyStep, targets: Targets): Map<ElementId, VisibilityAction> {
  const changes = new Map<ElementId, VisibilityAction>()
  for (const [id, covering] of targets) {
    let best: { action: VisibilityAction; at: number } | null = null
    for (const action of step.actions) {
      if (action.kind !== 'reveal' && action.kind !== 'hide') continue
      const at = closest(covering, action.targets)
      if (at === null) continue
      const closer = !best || at > best.at || (at === best.at && action.kind === 'reveal' && best.action.kind === 'hide')
      if (closer) best = { action, at }
    }
    if (best) changes.set(id, best.action)
  }
  return changes
}

function visibleFromStart(
  targets: Targets,
  changes: readonly ReadonlyMap<ElementId, VisibilityAction>[],
  overrides: Readonly<Record<string, 'hidden' | 'visible'>>,
): Map<ElementId, boolean> {
  return new Map(
    [...targets].map(([id, covering]): [ElementId, boolean] => {
      const [nearest] = [...covering].filter(([target]) => Object.hasOwn(overrides, target)).sort(([, a], [, b]) => b - a)
      if (nearest) return [id, overrides[nearest[0]] === 'visible']
      return [id, changes.find((change) => change.has(id))?.get(id)?.kind !== 'reveal']
    }),
  )
}

interface Highlight {
  elements: ReadonlySet<ElementId>
  dimOpacity: number
}

function opacities(visible: ReadonlyMap<ElementId, boolean>, highlight: Highlight | null): Map<ElementId, number> {
  const active = highlight !== null && [...highlight.elements].some((id) => visible.get(id))
  return new Map(
    [...visible].map(([id, shown]) => [id, !shown ? 0 : active && !highlight.elements.has(id) ? highlight.dimOpacity : 1]),
  )
}

/* ------------------------------------------------------------------ *
 * Nøkkelbildene
 * ------------------------------------------------------------------ */

const durationOf = (action: LegacyAction): number => action.durationMs ?? DEFAULT_MS[action.kind]

/** Den vanligste varigheten, og den lengste av dem ved likt antall. */
function commonDuration(durations: Iterable<number>): number | undefined {
  const counts = new Map<number, number>()
  for (const duration of durations) counts.set(duration, (counts.get(duration) ?? 0) + 1)
  return [...counts].sort(([a, countA], [b, countB]) => countB - countA || b - a)[0]?.[0]
}

/**
 * Nøkkelbildene trinnene på en slide tilsvarer. Tom uten trinn, og for trinn
 * som ikke har den formen de ble lagret i.
 */
export function stepsToKeyframes(slide: { id?: unknown; root?: unknown; presentationSteps?: unknown }): Keyframe[] {
  const parsed = legacyStepsSchema.safeParse(slide.presentationSteps)
  if (!parsed.success) return []
  const { targets, known } = targetsOf(slide.root)
  const hasTarget = (action: LegacyAction) => action.kind === 'clear-highlight' || action.targets.some((target) => known.has(target))
  const steps = parsed.data.steps
    .map((step) => ({ ...step, actions: step.actions.filter(hasTarget) }))
    .filter((step) => step.actions.length > 0)
  if (steps.length === 0) return []

  const changes = steps.map((step) => visibilityChanges(step, targets))
  let visible = visibleFromStart(targets, changes, parsed.data.initialVisibility ?? {})
  let highlight: Highlight | null = null
  let before = opacities(visible, highlight)

  const keyframe = (id: string, now: ReadonlyMap<ElementId, number>, timing: ReadonlyMap<ElementId, number>): Keyframe => {
    const durationMs = commonDuration(timing.values())
    const elements: Record<ElementId, ElementState> = {}
    for (const [elementId, opacity] of now) {
      const own = timing.get(elementId)
      const motion = own === undefined || own === durationMs ? undefined : { durationMs: own }
      const state = storedElementState({ opacity, motion }, null)
      if (state) elements[elementId] = state
    }
    return keyframeOf(id, storedEntry({ durationMs }), elements)
  }

  const keyframes = [keyframe(`${String(slide.id)}#start`, before, new Map())]
  steps.forEach((step, index) => {
    visible = new Map([...visible].map(([id, shown]) => [id, changes[index].has(id) ? changes[index].get(id)!.kind === 'reveal' : shown]))
    const emphasis = step.actions.find((action) => action.kind === 'highlight' || action.kind === 'clear-highlight')
    if (emphasis?.kind === 'highlight') {
      const elements = [...targets].filter(([, covering]) => closest(covering, emphasis.targets) !== null).map(([id]) => id)
      highlight = { elements: new Set(elements), dimOpacity: emphasis.dimOpacity ?? DEFAULT_DIM_OPACITY }
    } else if (emphasis) {
      highlight = null
    }
    const now = opacities(visible, highlight)
    // Bytter elementet synlighet, gjelder varigheten til det som byttet den;
    // toner det bare ned eller opp, varigheten til fremhevingen i trinnet.
    const longest = Math.max(...step.actions.map(durationOf))
    const timing = new Map<ElementId, number>()
    for (const [id, opacity] of now) {
      const was = before.get(id)!
      if (was === opacity) continue
      const switched = (was === 0) !== (opacity === 0) ? changes[index].get(id) : undefined
      timing.set(id, switched ? durationOf(switched) : emphasis ? durationOf(emphasis) : longest)
    }
    keyframes.push(keyframe(step.id, now, timing))
    before = now
  })
  return keyframes
}
