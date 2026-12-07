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

import type { ContentSlide, LayoutNode, StepActionKind, StepTargetId, ZoneContent, ZoneContentKind } from './types'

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
