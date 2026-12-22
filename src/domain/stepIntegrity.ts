/**
 * Presentasjonstrinnenes gyldighet og avstemming (IMPLEMENTATION_PLAN.md
 * § 24.1 A og D).
 *
 * Tre ting, delt av skjemaet, kommandoene, innlastingen og de to commit-veiene:
 *
 *  - `presentationStepsRefusal`: hvorfor en sekvens ikke kan lagres på en
 *    slide, med hvor feilen står. Samme spørsmål ved innlasting og i hver
 *    kommando, så et lagret dokument aldri er gyldig på en annen måte enn det
 *    en kommando godtar.
 *  - `reconcilePresentationSteps(before, after)`: rydder trinnene etter en
 *    hel kommando, så de bare peker på mål som finnes. Ingen enkeltkommando
 *    trenger å huske trinnene.
 *  - `remapPresentationSteps`: trinnene på en kopi av en hel slide, pekende
 *    på kopiens elementer.
 *
 * **Commit-veiene** som kjører `reconcilePresentationSteps` (én gang per
 * kommando, mot dokumentet før kommandoen og når hele kommandoen er ferdig –
 * aldri i `withSlide`, fordi en flytting som først tømmer kilden og så fyller
 * målet ellers ville miste trinnet underveis):
 *
 *  1. Editoren: `commit` i `src/state/store.ts`, som `run`, `runStructural` og
 *     den holdte endringen ved brutt bildedeponering alle går gjennom.
 *  2. Agent Core (REST og MCP): `mutatePresentation` i
 *     `src/agent/presentation.ts`.
 *  3. Innlasting: `repairPresentation` i `domain/migrations.ts`, uten
 *     `before`.
 *
 * Nye veier som skriver et dokument etter en kommando, skal gå gjennom en av
 * disse. Nøkkelbildene (`keyframes/integrity.ts`) avstemmes på de samme stedene.
 * `src/agent/stepCommitPaths.test.ts` prøver begge commit-veiene.
 */

import {
  DEFAULT_DIM_OPACITY,
  DIM_OPACITY_MAX,
  DIM_OPACITY_MIN,
  MAX_PRESENTATION_STEPS,
  STEP_DEFAULT_MS,
  STEP_MAX_MS,
  isDimOpacityStep,
  isStepElement,
  stepTargetIndex,
  targetKindIn,
  type StepTargetIndex,
} from './presentationSteps'
import { newStepId } from './ids'
import type {
  ContentSlide,
  LayoutNode,
  Presentation,
  PresentationStep,
  PresentationSteps,
  StepAction,
  StepActionKind,
  StepInitialVisibility,
  StepTargetId,
} from './types'

/* ------------------------------------------------------------------ *
 * Gyldighet
 * ------------------------------------------------------------------ */

/** Hva som er galt med en sekvens, og hvor. */
export interface StepsRefusal {
  message: string
  stepIndex?: number
  actionIndex?: number
  targetId?: StepTargetId
}

function hasTargets(action: StepAction): action is Extract<StepAction, { targets: StepTargetId[] }> {
  return action.kind !== 'clear-highlight'
}

/** Målene en handling har; `clear-highlight` har ingen. */
export function actionTargets(action: StepAction): readonly StepTargetId[] {
  return hasTargets(action) ? action.targets : []
}

function durationRefusal(ms: number | undefined): string | null {
  if (ms === undefined) return null
  if (!Number.isInteger(ms) || ms < 0 || ms > STEP_MAX_MS) {
    return `Varigheten må være hele millisekunder fra 0 (momentant) til ${STEP_MAX_MS}.`
  }
  return null
}

function actionRefusal(action: StepAction, index: StepTargetIndex): Omit<StepsRefusal, 'stepIndex' | 'actionIndex'> | null {
  const duration = durationRefusal(action.durationMs)
  if (duration) return { message: duration }
  if (action.kind === 'highlight' && action.dimOpacity !== undefined && !isDimOpacityStep(action.dimOpacity)) {
    return {
      message: `Nedtoningen må være fra ${DIM_OPACITY_MIN} til ${DIM_OPACITY_MAX} i steg på 0,05.`,
    }
  }
  if (!hasTargets(action)) return null
  if (action.targets.length === 0) return { message: 'Handlingen må ha minst ett mål.' }
  const seen = new Set<string>()
  for (const target of action.targets) {
    if (seen.has(target)) return { message: 'Det samme målet står to ganger i handlingen.', targetId: target }
    seen.add(target)
    if (!targetKindIn(index, target)) {
      return {
        message: 'Målet finnes ikke på sliden. Et mål er et kort, et bilde eller en gruppe (delingsnode), aldri en sone-id.',
        targetId: target,
      }
    }
  }
  return null
}

function stepRefusal(step: PresentationStep, index: StepTargetIndex): Omit<StepsRefusal, 'stepIndex'> | null {
  if (step.actions.length === 0) return { message: 'Et trinn må ha minst én handling.' }
  const kinds = new Set<StepActionKind>()
  for (const [actionIndex, action] of step.actions.entries()) {
    if (kinds.has(action.kind)) return { message: 'Et trinn kan ha høyst én handling av hver type.', actionIndex }
    kinds.add(action.kind)
    const refusal = actionRefusal(action, index)
    if (refusal) return { ...refusal, actionIndex }
  }
  if (kinds.has('highlight') && kinds.has('clear-highlight')) {
    return { message: 'Et trinn kan ikke både fremheve og oppheve fremhevingen.' }
  }
  const reveal = step.actions.find((action) => action.kind === 'reveal')
  const revealed = new Set(reveal ? actionTargets(reveal) : [])
  const hideIndex = step.actions.findIndex((action) => action.kind === 'hide')
  const both = hideIndex < 0 ? undefined : actionTargets(step.actions[hideIndex]).find((target) => revealed.has(target))
  if (both !== undefined) {
    return { message: 'Det samme målet kan ikke både avdekkes og skjules i ett trinn.', actionIndex: hideIndex, targetId: both }
  }
  return null
}

/**
 * Hvorfor `steps` ikke kan stå på denne sliden, eller `null`.
 *
 * Formen (felt og typer) er skjemaets; dette er reglene i § 24.1 A som
 * avhenger av sliden: målene må finnes, en handling av hver type per trinn,
 * aldri samme mål-id både avdekket og skjult, lovlige varigheter og
 * nedtoning, høyst `MAX_PRESENTATION_STEPS` trinn med unike id-er, og
 * overstyringer av utgangstilstanden bare for mål som finnes.
 */
export function presentationStepsRefusal(
  slide: Pick<ContentSlide, 'root'>,
  steps: PresentationSteps,
): StepsRefusal | null {
  if (steps.steps.length === 0) return { message: 'En lagret sekvens har minst ett trinn.' }
  if (steps.steps.length > MAX_PRESENTATION_STEPS) {
    return { message: `En slide kan ha høyst ${MAX_PRESENTATION_STEPS} presentasjonstrinn.` }
  }
  const index = stepTargetIndex(slide)
  const ids = new Set<string>()
  for (const [stepIndex, step] of steps.steps.entries()) {
    if (!step.id) return { message: 'Trinnet mangler id.', stepIndex }
    if (ids.has(step.id)) return { message: 'To trinn har samme id.', stepIndex }
    ids.add(step.id)
    const refusal = stepRefusal(step, index)
    if (refusal) return { ...refusal, stepIndex }
  }
  for (const [target, visibility] of Object.entries(steps.initialVisibility ?? {})) {
    if (visibility !== 'hidden' && visibility !== 'visible') {
      return { message: 'Utgangstilstanden er enten skjult eller synlig.', targetId: target }
    }
    if (!targetKindIn(index, target)) {
      return { message: 'Utgangstilstanden gjelder et mål som ikke finnes på sliden.', targetId: target }
    }
  }
  return null
}

/* ------------------------------------------------------------------ *
 * Lagret form
 * ------------------------------------------------------------------ */

/** En handling uten verdier som er lik standard. Samme objekt når ingenting endres. */
export function storedStepAction(action: StepAction): StepAction {
  let stored = action
  if (stored.durationMs === STEP_DEFAULT_MS[stored.kind]) {
    const { durationMs: _duration, ...rest } = stored
    stored = rest as StepAction
  }
  if (stored.kind === 'highlight' && stored.dimOpacity !== undefined) {
    const dim = Math.round(stored.dimOpacity * 100) / 100
    if (dim === DEFAULT_DIM_OPACITY) {
      const { dimOpacity: _dim, ...rest } = stored
      stored = rest
    } else if (dim !== stored.dimOpacity) {
      stored = { ...stored, dimOpacity: dim }
    }
  }
  return stored
}

/**
 * En sekvens i lagret form: standardverdier fjernet, tom overstyringsliste
 * fjernet, og ingen sekvens i det hele tatt uten trinn.
 */
export function storedPresentationSteps(steps: PresentationSteps): PresentationSteps | undefined {
  if (steps.steps.length === 0) return undefined
  const stored: PresentationSteps = {
    steps: steps.steps.map((step) => ({ id: step.id, actions: step.actions.map(storedStepAction) })),
  }
  const initial = steps.initialVisibility
  if (initial && Object.keys(initial).length > 0) stored.initialVisibility = { ...initial }
  return stored
}

/** Sliden med `steps` som sin sekvens, eller uten sekvens når den er tom. */
export function withPresentationSteps<S extends ContentSlide>(slide: S, steps: PresentationSteps | undefined): S {
  const { presentationSteps: _old, ...rest } = slide
  return (steps ? { ...rest, presentationSteps: steps } : rest) as S
}

/* ------------------------------------------------------------------ *
 * Avstemming
 * ------------------------------------------------------------------ */

/**
 * Målene på en slide som et tre: for hvert mål (element eller gruppe)
 * gruppene over det, og for hver gruppe målene rett under den, i lesefølge.
 */
interface TargetTree {
  ancestors: Map<StepTargetId, StepTargetId[]>
  children: Map<StepTargetId, StepTargetId[]>
}

function targetTree(root: LayoutNode): TargetTree {
  const tree: TargetTree = { ancestors: new Map(), children: new Map() }
  const visit = (node: LayoutNode, above: StepTargetId[]): StepTargetId | null => {
    if (node.kind === 'leaf') {
      if (!isStepElement(node.content)) return null
      tree.ancestors.set(node.content.id, above)
      return node.content.id
    }
    tree.ancestors.set(node.id, above)
    const below = [...above, node.id]
    tree.children.set(
      node.id,
      node.children.flatMap((child) => visit(child, below) ?? []),
    )
    return node.id
  }
  visit(root, [])
  return tree
}

/**
 * Hvor nær målet er et annet mål i treet: 0 for det samme, ellers antall
 * nivåer opp. Uendelig når det ikke dekker det.
 */
function distance(tree: TargetTree, target: StepTargetId, covered: StepTargetId): number {
  if (target === covered) return 0
  const above = tree.ancestors.get(covered)
  const at = above ? above.lastIndexOf(target) : -1
  return at < 0 || !above ? Number.POSITIVE_INFINITY : above.length - at
}

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids)]
}

interface ReconcileContext {
  now: StepTargetIndex
  /** Sliden før kommandoen, eller `null` ved innlasting. */
  before: TargetTree | null
}

/**
 * Det et lagret mål blir: seg selv når det fortsatt er et mål. En gruppe som
 * forsvant, blir de største målene under den i `before` som fortsatt finnes –
 * en undergruppe som fortsatt er en gruppe, ellers elementene – i lesefølge.
 * Ellers ingenting.
 *
 * Det største målet, ikke elementene: en undergruppe som står igjen, kan ha
 * sin egen overstyring eller handling, og den skal fortsatt være nærmest
 * elementene sine (§ 24.1 D).
 */
function carried(context: ReconcileContext, target: StepTargetId): StepTargetId[] {
  if (targetKindIn(context.now, target)) return [target]
  const children = context.before?.children.get(target)
  return children ? children.flatMap((child) => carried(context, child)) : []
}

/** Nærmeste avstand i `before` fra en handlings opprinnelige mål til et mål. */
function closeness(context: ReconcileContext, original: readonly StepTargetId[], covered: StepTargetId): number {
  const before = context.before
  if (!before) return Number.POSITIVE_INFINITY
  return Math.min(...original.map((target) => distance(before, target, covered)))
}

/** Hvor dypt et mål sto i `before`; −1 når det ikke fantes der. */
function depthBefore(context: ReconcileContext, target: StepTargetId): number {
  return context.before?.ancestors.get(target)?.length ?? -1
}

function reconciledStep(context: ReconcileContext, step: PresentationStep): PresentationStep | null {
  const targets = new Map<StepAction['kind'], string[]>()
  for (const action of step.actions) {
    if (hasTargets(action)) targets.set(action.kind, unique(action.targets.flatMap((target) => carried(context, target))))
  }
  /* Samme id i både reveal og hide kan bare oppstå når en forsvunnet gruppe
     ble erstattet av målene under seg. Den blir stående der målet var nærmest
     i `before` – samme regel som nærmeste mål vinner ved avspilling; uten svar
     (lik avstand) står den i ingen av dem. */
  const reveal = targets.get('reveal')
  const hide = targets.get('hide')
  if (reveal && hide) {
    const hidden = new Set(hide)
    const original = (kind: 'reveal' | 'hide') => actionTargets(step.actions.find((action) => action.kind === kind)!)
    for (const id of reveal.filter((target) => hidden.has(target))) {
      const toReveal = closeness(context, original('reveal'), id)
      const toHide = closeness(context, original('hide'), id)
      if (toReveal >= toHide) targets.set('reveal', targets.get('reveal')!.filter((element) => element !== id))
      if (toHide >= toReveal) targets.set('hide', targets.get('hide')!.filter((element) => element !== id))
    }
  }
  const actions = step.actions.flatMap((action): StepAction[] => {
    if (!hasTargets(action)) return [action]
    const kept = targets.get(action.kind)!
    if (kept.length === 0) return []
    const same = kept.length === action.targets.length && kept.every((id, at) => id === action.targets[at])
    return [same ? action : { ...action, targets: kept }]
  })
  if (actions.length === 0) return null
  const same = actions.length === step.actions.length && actions.every((action, at) => action === step.actions[at])
  return same ? step : { ...step, actions }
}

function reconciledInitial(
  context: ReconcileContext,
  initial: Record<StepTargetId, StepInitialVisibility>,
): Record<StepTargetId, StepInitialVisibility> {
  const result: Record<StepTargetId, StepInitialVisibility> = {}
  // Først de som fortsatt er mål. Så en forsvunnet gruppes overstyring på
  // målene som erstatter den, uten å overkjøre en overstyring et mål har selv,
  // og den dypeste forsvunne gruppen først: den var nærmest målene sine, så
  // dens overstyring er den som gjaldt.
  const entries = Object.entries(initial)
  for (const [target, visibility] of entries) {
    if (targetKindIn(context.now, target)) result[target] = visibility
  }
  const vanished = entries
    .filter(([target]) => !targetKindIn(context.now, target))
    .sort(([a], [b]) => depthBefore(context, b) - depthBefore(context, a))
  for (const [target, visibility] of vanished) {
    for (const replacement of carried(context, target)) {
      if (!(replacement in result)) result[replacement] = visibility
    }
  }
  return result
}

/**
 * Trinnene på `after` avstemt mot sliden slik den var før kommandoen
 * (`before`, eller `null` ved innlasting). Samme objekt når ingenting endres.
 *
 * Mål som ikke lenger er mål fjernes; en gruppe som forsvant, erstattes av de
 * største målene under den i `before` som fortsatt finnes (en undergruppe som
 * fortsatt er en gruppe, ellers elementene), i lesefølge. Det samme gjelder
 * overstyringer av utgangstilstanden. For elementene som står igjen, snur
 * dermed verken utgangstilstanden eller hvilken handling som vinner. Deretter
 * fjernes handlinger uten mål (ikke `clear-highlight`), trinn uten handlinger
 * og overstyringer for mål som er borte, og hele sekvensen når ingen trinn står
 * igjen. Deterministisk og idempotent.
 */
export function reconcileSlideSteps<S extends ContentSlide>(before: ContentSlide | null, after: S): S {
  const steps = after.presentationSteps
  if (!steps) return after
  if (before && before.root === after.root && before.presentationSteps === steps) return after
  const context: ReconcileContext = {
    now: stepTargetIndex(after),
    before: before ? targetTree(before.root) : null,
  }
  const kept = steps.steps.flatMap((step) => {
    const reconciled = reconciledStep(context, step)
    return reconciled ? [reconciled] : []
  })
  if (kept.length === 0) return withPresentationSteps(after, undefined)
  const initial = steps.initialVisibility ? reconciledInitial(context, steps.initialVisibility) : undefined
  const sameSteps = kept.length === steps.steps.length && kept.every((step, at) => step === steps.steps[at])
  const sameInitial =
    !steps.initialVisibility ||
    (Object.keys(initial!).length === Object.keys(steps.initialVisibility).length &&
      Object.entries(initial!).every(([target, visibility]) => steps.initialVisibility![target] === visibility))
  if (sameSteps && sameInitial) return after
  const next: PresentationSteps = { steps: kept }
  if (initial && Object.keys(initial).length > 0) next.initialVisibility = initial
  return withPresentationSteps(after, next)
}

function contentSlidesById(presentation: Pick<Presentation, 'slides' | 'sandboxSlides'>): Map<string, ContentSlide> {
  const result = new Map<string, ContentSlide>()
  for (const slide of [...presentation.slides, ...(presentation.sandboxSlides ?? [])]) {
    if (slide.kind === 'content') result.set(slide.id, slide)
  }
  return result
}

/**
 * Hele dokumentet avstemt etter én kommando: hver innholdsslide (i dekket og
 * i sandkassen) mot slide med samme id i `before`. Samme objekt når ingen
 * slide endres, så en kommando som ikke rørte trinnene ikke gir en ny skriving.
 */
export function reconcilePresentationSteps<P extends Pick<Presentation, 'slides' | 'sandboxSlides'>>(
  before: Pick<Presentation, 'slides' | 'sandboxSlides'> | null,
  after: P,
): P {
  const previous = before ? contentSlidesById(before) : new Map<string, ContentSlide>()
  let changed = false
  const reconcile = <S extends P['slides'][number]>(slide: S): S => {
    if (slide.kind !== 'content') return slide
    const next = reconcileSlideSteps(previous.get(slide.id) ?? null, slide)
    if (next !== slide) changed = true
    return next as S
  }
  const slides = after.slides.map(reconcile)
  const sandboxSlides = after.sandboxSlides?.map(reconcile)
  if (!changed) return after
  return { ...after, slides, ...(sandboxSlides ? { sandboxSlides } : {}) } as P
}

/* ------------------------------------------------------------------ *
 * Kopiering av en hel slide
 * ------------------------------------------------------------------ */

/**
 * Trinnene til en kopi av en hel slide: mål og overstyringer oversatt med
 * id-kartet fra kopieringen (`cloneSubtreeWithNewIds`), og nye trinn-id-er.
 * Et mål kartet ikke kjenner, står igjen og ryddes av avstemmingen.
 */
export function remapPresentationSteps(steps: PresentationSteps, ids: ReadonlyMap<string, string>): PresentationSteps {
  const map = (id: string) => ids.get(id) ?? id
  const copied: PresentationSteps = {
    steps: steps.steps.map((step) => ({
      id: newStepId(),
      actions: step.actions.map((action) => (hasTargets(action) ? { ...action, targets: action.targets.map(map) } : { ...action })),
    })),
  }
  if (steps.initialVisibility) {
    copied.initialVisibility = Object.fromEntries(
      Object.entries(steps.initialVisibility).map(([target, visibility]) => [map(target), visibility]),
    )
  }
  return copied
}
