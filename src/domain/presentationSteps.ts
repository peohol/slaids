/**
 * Presentasjonstrinn (IMPLEMENTATION_PLAN.md § 24.1 A og C).
 *
 * Standarder og grenser, hva som kan være mål for et trinn, og hvordan et mål
 * løses til elementene det treffer. Tilstanden i hvert trinn, tidsbruken og
 * beskrivelsene bygger på dette.
 *
 * Et **element** er innholdet i én endesone av typene i `STEP_ELEMENT_KINDS`.
 * En **gruppe** er en delingsnode; den står for elementene som til enhver tid
 * ligger under den. Mål er id-er, aldri posisjoner: et element er innholdets
 * id (som følger innholdet når det flyttes på sliden), en gruppe er
 * delingsnodens id. En endesones node-id er aldri et mål, fordi `splitLeaf`
 * gjenbruker den som id på delingen som erstatter sonen.
 */

import { CONTENT_KIND_LABELS } from './content'
import { collectContent } from './layout'
import { docToPlainText } from './richdoc'
import type {
  CardBody,
  ContentSlide,
  LayoutNode,
  PresentationStep,
  Slide,
  StepAction,
  StepActionKind,
  StepTargetId,
  ZoneContent,
  ZoneContentKind,
} from './types'

/** Innholdstypene som kan være mål. Ikke luft, tom sone eller video (§ 24.1 G). */
export const STEP_ELEMENT_KINDS = [
  'container',
  'untitled-card',
  'titled-card',
  'image',
  'titled-image-card',
] as const satisfies readonly ZoneContentKind[]

/** Standardvarigheten per handling, i millisekunder. */
export const STEP_DEFAULT_MS: Readonly<Record<StepActionKind, number>> = Object.freeze({
  reveal: 150,
  hide: 150,
  highlight: 200,
  'clear-highlight': 200,
})

/** Lengste varighet for en handling. 0 er momentant og alltid lov. */
export const STEP_MAX_MS = 2000

/** Hvor mye øvrige synlige elementer tones ned til ved fremheving, som andel av sin vanlige opasitet. */
export const DEFAULT_DIM_OPACITY = 0.3
export const DIM_OPACITY_MIN = 0.1
export const DIM_OPACITY_MAX = 0.9
export const DIM_OPACITY_STEP = 0.05

/** Flest trinn én slide kan ha. */
export const MAX_PRESENTATION_STEPS = 50

/** Handlingene som har mål; `clear-highlight` har ingen. */
export const TARGETED_STEP_ACTIONS = ['reveal', 'hide', 'highlight'] as const satisfies readonly StepActionKind[]

/** Om et innhold kan være mål for et trinn. */
export function isStepElement(content: ZoneContent | null | undefined): content is ZoneContent {
  return !!content && STEP_ELEMENT_KINDS.some((kind) => kind === content.kind)
}

/**
 * Målene en slide har nå, fra én gjennomgang av treet: elementene i lesefølge
 * og hver gruppe med elementene under den. For den som skal slå opp mange mål.
 */
export interface StepTargetIndex {
  elements: readonly string[]
  groups: ReadonlyMap<string, readonly string[]>
}

export function stepTargetIndex(slide: Pick<ContentSlide, 'root'>): StepTargetIndex {
  const groups = new Map<string, string[]>()
  const visit = (node: LayoutNode): string[] => {
    if (node.kind === 'leaf') return isStepElement(node.content) ? [node.content.id] : []
    const under = node.children.flatMap(visit)
    groups.set(node.id, under)
    return under
  }
  return { elements: visit(slide.root), groups }
}

/** Alle elementer på sliden, som innholds-id-er i lesefølge. */
export function eligibleElements(slide: Pick<ContentSlide, 'root'>): string[] {
  return [...stepTargetIndex(slide).elements]
}

/** Hva et mål er på sliden nå: et element, en gruppe, eller ingenting. */
export type StepTargetKind = 'element' | 'group'

export function targetKindIn(index: StepTargetIndex, targetId: StepTargetId): StepTargetKind | null {
  if (index.groups.has(targetId)) return 'group'
  return index.elements.includes(targetId) ? 'element' : null
}

export function stepTargetKind(slide: Pick<ContentSlide, 'root'>, targetId: StepTargetId): StepTargetKind | null {
  return targetKindIn(stepTargetIndex(slide), targetId)
}

/** Som `resolveStepTarget`, mot en ferdig indeks. */
export function resolveTargetIn(index: StepTargetIndex, targetId: StepTargetId): string[] {
  const group = index.groups.get(targetId)
  if (group) return [...group]
  return index.elements.includes(targetId) ? [targetId] : []
}

/**
 * Elementene et mål treffer nå: et element er seg selv, en gruppe er
 * elementene under den i lesefølge (luft, tomme soner og videoer under den
 * påvirkes ikke), og et ugyldig mål treffer ingenting.
 */
export function resolveStepTarget(slide: Pick<ContentSlide, 'root'>, targetId: StepTargetId): string[] {
  return resolveTargetIn(stepTargetIndex(slide), targetId)
}

/** Om dimOpacity ligger på trinnstigen 0,1–0,9 i steg på 0,05. */
export function isDimOpacityStep(value: number): boolean {
  if (!Number.isFinite(value) || value < DIM_OPACITY_MIN - 1e-9 || value > DIM_OPACITY_MAX + 1e-9) return false
  const steps = value / DIM_OPACITY_STEP
  return Math.abs(steps - Math.round(steps)) < 1e-6
}

/* ------------------------------------------------------------------ *
 * Tilstand, tid, beskrivelser og varsler (§ 24.1 C)
 * ------------------------------------------------------------------ */

/** Hvordan ett element ser ut i ett trinn. */
export interface ElementStepState {
  visible: boolean
  /** Fremhevet: blant målene til en fremheving som er aktiv. */
  focused: boolean
  /** Synlig, men nedtonet fordi noe annet er fremhevet. */
  dimmed: boolean
  /** Den ene faktoren trinnet gir elementet: 0 skjult, nedtoningen, ellers 1. */
  opacity: number
}

/** Tilstanden i ett trinn, per innholds-id i lesefølge. */
export type StepState = ReadonlyMap<string, ElementStepState>

/** Hvor et elements utgangstilstand kommer fra. */
export type InitialVisibilitySource = 'element' | 'group' | 'derived'

export interface InitialElementVisibility {
  visible: boolean
  /** Overstyrt på elementet, på nærmeste gruppe med en overstyring, eller avledet. */
  source: InitialVisibilitySource
}

/** Hvor mange trinn sliden har. 0 for alt som ikke er en ordinær innholdsslide med trinn. */
export function stepCount(slide: Slide | null | undefined): number {
  return slide?.kind === 'content' ? (slide.presentationSteps?.steps.length ?? 0) : 0
}

function stepsOf(slide: Slide): readonly PresentationStep[] {
  return slide.kind === 'content' ? (slide.presentationSteps?.steps ?? []) : []
}

/**
 * Elementene på sliden og gruppene over hvert av dem, fra roten og innover.
 * Et mål dekker et element når målet er elementet selv eller en gruppe over
 * det; jo lenger inn i treet målet står, jo nærmere er det.
 */
interface ElementIndex {
  /** Elementene i lesefølge. */
  order: readonly string[]
  /** Hvor nært et mål står elementet: elementet selv er nærmest, så den innerste gruppen. */
  closeness: (elementId: string, targetId: string) => number | null
}

const SELF = Number.POSITIVE_INFINITY

function indexElements(slide: Slide): ElementIndex {
  const order: string[] = []
  const groups = new Map<string, ReadonlyMap<string, number>>()
  if (slide.kind === 'content') {
    const walk = (node: LayoutNode, path: readonly string[]): void => {
      if (node.kind === 'split') {
        for (const child of node.children) walk(child, [...path, node.id])
        return
      }
      if (!isStepElement(node.content)) return
      order.push(node.content.id)
      groups.set(node.content.id, new Map(path.map((groupId, depth) => [groupId, depth])))
    }
    walk(slide.root, [])
  }
  return {
    order,
    closeness: (elementId, targetId) => {
      if (targetId === elementId) return groups.has(elementId) ? SELF : null
      return groups.get(elementId)?.get(targetId) ?? null
    },
  }
}

type VisibilityKind = 'reveal' | 'hide'

/**
 * Hva ett trinn gjør med synligheten til hvert element det treffer.
 *
 * Treffer avdekking og skjuling samme element gjennom ulike mål, gjelder
 * handlingen med det nærmeste målet: elementet selv, ellers den innerste
 * gruppen. Står det likt – samme mål i begge, som valideringen avviser – vinner
 * avdekkingen, så en ugyldig slide heller viser for mye enn for lite.
 */
function visibilityChanges(step: PresentationStep, index: ElementIndex): Map<string, StepAction & { kind: VisibilityKind }> {
  const best = new Map<string, { action: StepAction & { kind: VisibilityKind }; closeness: number }>()
  for (const action of step.actions) {
    if (action.kind !== 'reveal' && action.kind !== 'hide') continue
    for (const elementId of index.order) {
      let closeness: number | null = null
      for (const target of action.targets) {
        const c = index.closeness(elementId, target)
        if (c !== null && (closeness === null || c > closeness)) closeness = c
      }
      if (closeness === null) continue
      const current = best.get(elementId)
      if (
        !current ||
        closeness > current.closeness ||
        (closeness === current.closeness && action.kind === 'reveal' && current.action.kind === 'hide')
      ) {
        best.set(elementId, { action, closeness })
      }
    }
  }
  return new Map([...best].map(([id, entry]) => [id, entry.action]))
}

/** Elementene et sett mål dekker, i lesefølge. */
function coveredBy(targets: readonly string[], index: ElementIndex): string[] {
  return index.order.filter((elementId) => targets.some((target) => index.closeness(elementId, target) !== null))
}

function initialVisibilityFrom(slide: Slide, index: ElementIndex): Map<string, InitialElementVisibility> {
  const overrides = slide.kind === 'content' ? (slide.presentationSteps?.initialVisibility ?? {}) : {}
  const changes = stepsOf(slide).map((step) => visibilityChanges(step, index))
  const result = new Map<string, InitialElementVisibility>()
  for (const elementId of index.order) {
    // Nærmeste overstyring: elementets egen, ellers den innerste gruppens.
    let override: { visible: boolean; closeness: number } | null = null
    for (const [targetId, value] of Object.entries(overrides)) {
      const closeness = index.closeness(elementId, targetId)
      if (closeness === null || (override && override.closeness >= closeness)) continue
      override = { visible: value === 'visible', closeness }
    }
    if (override) {
      result.set(elementId, { visible: override.visible, source: override.closeness === SELF ? 'element' : 'group' })
      continue
    }
    // Ellers: skjult hvis og bare hvis første synlighetshandling er en avdekking.
    const first = changes.find((change) => change.has(elementId))?.get(elementId)
    result.set(elementId, { visible: first?.kind !== 'reveal', source: 'derived' })
  }
  return result
}

/**
 * Utgangstilstanden per element: synlig eller skjult, og om det er overstyrt
 * (på elementet eller på nærmeste gruppe med en overstyring) eller avledet av
 * elementets første synlighetshandling.
 */
export function initialVisibility(slide: Slide): ReadonlyMap<string, InitialElementVisibility> {
  return initialVisibilityFrom(slide, indexElements(slide))
}

interface Highlight {
  elements: ReadonlySet<string>
  dimOpacity: number
}

interface RawState {
  visible: Map<string, boolean>
  highlight: Highlight | null
}

function dimOf(action: StepAction): number {
  return action.kind === 'highlight' ? (action.dimOpacity ?? DEFAULT_DIM_OPACITY) : DEFAULT_DIM_OPACITY
}

function rawStates(slide: Slide, index: ElementIndex, upTo: number): RawState[] {
  const initial = initialVisibilityFrom(slide, index)
  let state: RawState = {
    visible: new Map(index.order.map((id) => [id, initial.get(id)?.visible ?? true])),
    highlight: null,
  }
  const states = [state]
  const steps = stepsOf(slide)
  for (let k = 0; k < Math.min(upTo, steps.length); k += 1) {
    const step = steps[k]
    const visible = new Map(state.visible)
    for (const [elementId, action] of visibilityChanges(step, index)) visible.set(elementId, action.kind === 'reveal')
    let highlight = state.highlight
    for (const action of step.actions) {
      if (action.kind === 'highlight') highlight = { elements: new Set(coveredBy(action.targets, index)), dimOpacity: dimOf(action) }
      else if (action.kind === 'clear-highlight') highlight = null
    }
    state = { visible, highlight }
    states.push(state)
  }
  return states
}

function resolveState(raw: RawState, order: readonly string[]): StepState {
  const highlight = raw.highlight
  // Fremhevingen gjelder bare så lenge minst ett fremhevet element er synlig.
  const active = highlight !== null && [...highlight.elements].some((id) => raw.visible.get(id))
  const state = new Map<string, ElementStepState>()
  for (const id of order) {
    const visible = raw.visible.get(id) ?? true
    const focused = visible && active && highlight.elements.has(id)
    const dimmed = visible && active && !focused
    state.set(id, { visible, focused, dimmed, opacity: !visible ? 0 : dimmed ? highlight!.dimOpacity : 1 })
  }
  return state
}

/**
 * Tilstanden i trinn `step` (0 = utgangstilstanden), regnet ut av sliden alene.
 *
 * Et trinn utenfor sliden er sidens siste (eller utgangstilstanden for et
 * negativt tall). Ugyldige mål ignoreres. En slide uten elementer gir en tom
 * tilstand.
 */
export function stepStateAt(slide: Slide, step: number): StepState {
  const index = indexElements(slide)
  const states = rawStates(slide, index, Math.max(0, Math.trunc(step) || 0))
  return resolveState(states[states.length - 1], index.order)
}

function durationOf(action: StepAction): number {
  return action.durationMs ?? STEP_DEFAULT_MS[action.kind]
}

/**
 * Varigheten per element for overgangen mellom to nabotrinn, i begge
 * retninger. Med i kartet er bare elementer som endrer seg.
 *
 * Et element som bytter synlighet bruker varigheten til handlingen som
 * byttet den; et som bare bytter nedtoning, varigheten til fremhevingen eller
 * opphevingen i trinnet, ellers den lengste handlingen i trinnet. Trinn som
 * ikke er naboer, gir et tomt kart: hopp er momentane.
 */
export function stepTiming(slide: Slide, from: number, to: number): ReadonlyMap<string, number> {
  const timing = new Map<string, number>()
  const k = Math.max(from, to)
  const steps = stepsOf(slide)
  if (Math.abs(from - to) !== 1 || Math.min(from, to) < 0 || k > steps.length) return timing
  const step = steps[k - 1]
  const index = indexElements(slide)
  const states = rawStates(slide, index, k)
  const before = resolveState(states[k - 1], index.order)
  const after = resolveState(states[k], index.order)
  const changes = visibilityChanges(step, index)
  const emphasis = step.actions.find((action) => action.kind === 'highlight' || action.kind === 'clear-highlight')
  const longest = Math.max(0, ...step.actions.map(durationOf))
  for (const id of index.order) {
    const a = before.get(id)!
    const b = after.get(id)!
    if (a.visible !== b.visible) timing.set(id, durationOf(changes.get(id)!))
    else if (a.opacity !== b.opacity) timing.set(id, emphasis ? durationOf(emphasis) : longest)
  }
  return timing
}

/* ---- Navn og beskrivelser ---------------------------------------- */

const LABEL_MAX_CHARS = 32

function shorten(text: string): string {
  const line = text.split('\n').map((part) => part.trim()).find((part) => part !== '') ?? ''
  const chars = [...line]
  return chars.length > LABEL_MAX_CHARS ? `${chars.slice(0, LABEL_MAX_CHARS - 1).join('').trimEnd()}…` : line
}

function contentText(content: ZoneContent): string {
  switch (content.kind) {
    case 'titled-card':
    case 'titled-image-card': {
      const title = shorten(docToPlainText(content.title))
      if (title) return title
      return content.kind === 'titled-image-card' ? shorten(docToPlainText(content.image.caption?.doc)) : bodyText(content.body)
    }
    case 'image':
      return shorten(docToPlainText(content.image.caption?.doc))
    case 'untitled-card':
    case 'container':
      return bodyText(content.body)
    default:
      return ''
  }
}

function bodyText(body: CardBody): string {
  for (const field of body.subfields) {
    const text = shorten(docToPlainText(field.doc))
    if (text) return text
  }
  return ''
}

/** Navnet et element har når det ikke har noen tekst: typen. */
const UNNAMED_LABELS: Partial<Record<ZoneContentKind, string>> = {
  'untitled-card': 'Kort uten tekst',
  'titled-card': 'Kort uten tekst',
  container: 'Beholder uten tekst',
  image: 'Bilde',
  'titled-image-card': 'Bildekort',
}

function elementName(content: ZoneContent): string {
  return contentText(content) || UNNAMED_LABELS[content.kind] || CONTENT_KIND_LABELS[content.kind]
}

/**
 * Navnet hvert innhold på sliden vises med. To elementer som ellers ville
 * hett det samme – to tomme kort, to like titler – får et løpenummer i
 * lesefølge («Kort uten tekst 1», «Kort uten tekst 2»), så en beskrivelse
 * aldri nevner to ulike elementer med samme navn.
 */
function contentNames(slide: Slide): Map<string, string> {
  const names = new Map<string, string>()
  if (slide.kind !== 'content') return names
  const contents = collectContent(slide.root)
  const base = new Map(contents.map((content) => [content.id, elementName(content)]))
  const elements = contents.filter(isStepElement)
  const counts = new Map<string, number>()
  for (const content of elements) counts.set(base.get(content.id)!, (counts.get(base.get(content.id)!) ?? 0) + 1)
  const seen = new Map<string, number>()
  for (const content of contents) {
    const name = base.get(content.id)!
    if (!isStepElement(content) || (counts.get(name) ?? 0) < 2) {
      names.set(content.id, name)
      continue
    }
    const number = (seen.get(name) ?? 0) + 1
    seen.set(name, number)
    names.set(content.id, `${name} ${number}`)
  }
  return names
}

function quoted(name: string): string {
  return `«${name}»`
}

/** «A», «A» og «B», «A», «B» og «C», «A», «B», «C» og 2 til. */
function listOf(names: readonly string[]): string {
  const shown = names.length > 4 ? names.slice(0, 3) : names
  const rest = names.length - shown.length
  const parts = shown.map(quoted)
  if (rest > 0) return `${parts.join(', ')} og ${rest} til`
  return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} og ${parts[parts.length - 1]}`
}

/**
 * Navnet på et mål, slik editoren og agentene viser det. Et element heter det
 * korttittelen sier, ellers bildeteksten eller første tekstlinje (forkortet),
 * ellers typen. En gruppe er «gruppe med N elementer («A», «B» …)».
 */
export function elementLabel(slide: Slide, targetId: string): string {
  const contents = contentNames(slide)
  const own = contents.get(targetId)
  if (own !== undefined) return own
  const members = slide.kind === 'content' ? resolveStepTarget(slide, targetId) : []
  if (members.length === 0) return 'ukjent element'
  const names = members.flatMap((id) => contents.get(id) ?? [])
  const sample = names.slice(0, 2).map(quoted).join(', ')
  const count = members.length === 1 ? '1 element' : `${members.length} elementer`
  return `gruppe med ${count} (${sample}${names.length > 2 ? ' …' : ''})`
}

const ACTION_VERBS: Record<StepAction['kind'], string> = {
  reveal: 'Avdekk',
  hide: 'Skjul',
  highlight: 'Fremhev',
  'clear-highlight': 'Opphev fremheving',
}

const ACTION_ORDER: readonly StepAction['kind'][] = ['reveal', 'hide', 'highlight', 'clear-highlight']

function describeAction(slide: Slide, action: StepAction): string {
  if (action.kind === 'clear-highlight') return ACTION_VERBS[action.kind]
  return `${ACTION_VERBS[action.kind]} ${listOf(action.targets.map((target) => elementLabel(slide, target)))}`
}

/**
 * En automatisk beskrivelse av trinnet, f.eks. «Avdekk «Mål» og «Metode» ·
 * Fremhev «Resultater»». Trinn 0 beskriver utgangstilstanden.
 */
export function describeStep(slide: Slide, step: number): string {
  if (step <= 0) {
    const hidden = [...initialVisibility(slide)].filter(([, entry]) => !entry.visible).map(([id]) => id)
    if (hidden.length === 0) return 'Utgangstilstand: alt vises'
    const contents = contentNames(slide)
    return `Utgangstilstand: ${listOf(hidden.map((id) => contents.get(id)!))} skjult`
  }
  const entry = stepsOf(slide)[step - 1]
  if (!entry) return ''
  const actions = [...entry.actions].sort((a, b) => ACTION_ORDER.indexOf(a.kind) - ACTION_ORDER.indexOf(b.kind))
  return actions.map((action) => describeAction(slide, action)).join(' · ')
}

/* ---- Varsler ------------------------------------------------------ */

export type StepWarningCode = 'never-shown' | 'highlight-hidden-only' | 'reveal-visible' | 'hide-hidden'

/** Et varsel, ikke en avvisning: sliden er gyldig, men gjør trolig ikke det forfatteren mente. */
export interface StepWarning {
  code: StepWarningCode
  /** Trinnet varselet gjelder (1-basert), eller `null` for hele sekvensen. */
  step: number | null
  /** Elementene (innholds-id-er) det gjelder, i lesefølge. */
  targetIds: string[]
  /** Ferdig norsk tekst. */
  message: string
}

/**
 * Det editoren og `validate_slide` varsler om: et element som aldri vises
 * under presentasjonen, en fremheving av bare skjulte elementer, avdekking av
 * noe som allerede er synlig, og skjuling av noe som allerede er skjult.
 */
export function stepWarnings(slide: Slide): StepWarning[] {
  const steps = stepsOf(slide)
  if (steps.length === 0) return []
  const index = indexElements(slide)
  const contents = contentNames(slide)
  const names = (ids: readonly string[]) => listOf(ids.map((id) => contents.get(id)!))
  const states = rawStates(slide, index, steps.length)
  const warnings: StepWarning[] = []
  steps.forEach((step, k) => {
    const before = states[k].visible
    const changes = visibilityChanges(step, index)
    const redundant = (kind: VisibilityKind, already: boolean) =>
      index.order.filter((id) => changes.get(id)?.kind === kind && (before.get(id) ?? true) === already)
    const revealed = redundant('reveal', true)
    if (revealed.length > 0) {
      warnings.push({
        code: 'reveal-visible',
        step: k + 1,
        targetIds: revealed,
        message: `Trinn ${k + 1} avdekker ${names(revealed)}, som allerede vises.`,
      })
    }
    const hidden = redundant('hide', false)
    if (hidden.length > 0) {
      warnings.push({
        code: 'hide-hidden',
        step: k + 1,
        targetIds: hidden,
        message: `Trinn ${k + 1} skjuler ${names(hidden)}, som allerede er skjult.`,
      })
    }
    const highlight = step.actions.find((action) => action.kind === 'highlight')
    if (highlight) {
      const after = states[k + 1].visible
      const covered = coveredBy(highlight.targets, index)
      if (covered.length > 0 && covered.every((id) => !after.get(id))) {
        warnings.push({
          code: 'highlight-hidden-only',
          step: k + 1,
          targetIds: covered,
          message: `Trinn ${k + 1} fremhever bare skjulte elementer, så ingenting fremheves.`,
        })
      }
    }
  })
  const never = index.order.filter((id) => states.every((state) => !state.visible.get(id)))
  if (never.length > 0) {
    warnings.push({
      code: 'never-shown',
      step: null,
      targetIds: never,
      message: `${names(never)} vises aldri under presentasjonen.`,
    })
  }
  return warnings
}
