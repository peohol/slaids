/**
 * Hurtigkommandoene for nøkkelbilder: Avdekk, Skjul, Fremhev og Opphev
 * fremheving (IMPLEMENTATION_PLAN.md § 24.2 K).
 *
 * De lager vanlige nøkkelbilder, skriver bare opasitet og lagrer ingenting om
 * seg selv. «Skjult» betyr her at samlet opasitet er 0, ikke `hidden`: Et
 * element som er flyttet ut av sliden, beholder forskyvningen sin.
 */

import { newKeyframeId } from '../ids'
import { slideElements, type SlideElement } from '../keyframes/elements'
import { shownElement } from '../keyframes/levels'
import { keyframeCount, slideKeyframes } from '../keyframes/pose'
import type { ElementId, Keyframe } from '../keyframes/types'
import { findSlide } from '../presentation'
import { err, ok, type Result } from '../result'
import type { Presentation } from '../types'
import { elementIdsRefusal } from './internal'
import { insertKeyframe, setKeyframes } from './keyframes'

/** Det meste et element som ikke er fremhevet, vises med. */
export const HIGHLIGHT_REST_OPACITY = 0.3

export interface KeyframeShortcutInput {
  slideId: string
  /** Nøkkelbildet kommandoen brukes på. Utelatt: det siste. */
  keyframeId?: string
  /** `new` (standard) lager et nytt nøkkelbilde etter det, `this` endrer det selv. */
  into?: 'new' | 'this'
  /** Id-en til det nye nøkkelbildet, så den som kaller, kan velge det. */
  id?: string
}

type ElementsInput = KeyframeShortcutInput & { elementIds: readonly ElementId[] }

/* ------------------------------------------------------------------ *
 * Synlighet
 * ------------------------------------------------------------------ */

/** Det som avdekkes ett og ett, fremheves og dempes: innholdet i sonene og linjene på en inndeling. */
const isObject = ({ kind }: SlideElement): boolean =>
  kind === 'content' || kind === 'section-title' || kind === 'section-subtitle'

/** Hierarkiet på én slide, med oppslagene kommandoene trenger. */
class ElementTree {
  private readonly byId: ReadonlyMap<ElementId, SlideElement>

  constructor(readonly elements: readonly SlideElement[]) {
    this.byId = new Map(elements.map((element) => [element.id, element]))
  }

  /** Elementet flaten viser for `id`. Det er der opasiteten skrives. */
  shownId(id: ElementId): ElementId {
    return shownElement(this.byId, id)
  }

  /** Fra det øverste nivået ned til og med elementet. */
  path(id: ElementId): SlideElement[] {
    const element = this.byId.get(id)
    if (!element) return []
    return element.parentId === null ? [element] : [...this.path(element.parentId), element]
  }

  /** Innholdet i en gruppe. Tomt for alt annet. */
  groupContents(id: ElementId): SlideElement[] {
    if (this.byId.get(id)?.kind !== 'group') return []
    return this.elements.filter((element) => element.kind === 'content' && this.path(element.id).some((above) => above.id === id))
  }

  /** Målene slik flaten viser dem, uten dem som ligger inni et annet mål. */
  targets(ids: readonly ElementId[]): ElementId[] {
    const shown = new Set(ids.map((id) => this.shownId(id)))
    return [...shown].filter((id) => !this.path(id).some((above) => above.id !== id && shown.has(above.id)))
  }
}

const opacityOf = (keyframe: Keyframe, id: ElementId): number => keyframe.elements?.[id]?.opacity ?? 1

function withOpacity(keyframe: Keyframe, id: ElementId, opacity: number): Keyframe {
  if (opacityOf(keyframe, id) === opacity) return keyframe
  return { ...keyframe, elements: { ...keyframe.elements, [id]: { ...keyframe.elements?.[id], opacity } } }
}

/**
 * Om samlet opasitet er over 0. En gruppe tegner ingenting selv, så den vises
 * bare når noe innhold i den gjør det.
 */
function isShown(tree: ElementTree, keyframe: Keyframe, id: ElementId): boolean {
  if (tree.path(id).some((element) => opacityOf(keyframe, element.id) === 0)) return false
  const contents = tree.groupContents(id)
  return contents.length === 0 || contents.some((content) => isShown(tree, keyframe, content.id))
}

/**
 * Nøkkelbildet der elementet vises. Bare nuller endres: Er noe over elementet
 * skjult, flyttes skjulingen ned til søsknene, så ikke hele gruppen eller
 * kortet kommer frem med det.
 */
function shown(tree: ElementTree, keyframe: Keyframe, id: ElementId): Keyframe {
  const path = tree.path(id)
  let next = keyframe
  let lifted = false
  for (const [level, above] of path.slice(0, -1).entries()) {
    if (opacityOf(next, above.id) === 0) {
      next = withOpacity(next, above.id, 1)
      lifted = true
    }
    // Søsknene på hvert nivå under det som ble løftet, var også skjult av det.
    if (!lifted) continue
    for (const child of tree.elements) {
      if (child.parentId !== above.id || child.id === path[level + 1].id) continue
      next = withOpacity(next, tree.shownId(child.id), 0)
    }
  }
  if (opacityOf(next, id) === 0) next = withOpacity(next, id, 1)
  if (isShown(tree, next, id)) return next
  // Gruppen var skjult fordi alt innholdet i den er det hver for seg.
  return tree.groupContents(id).reduce((result, content) => shown(tree, result, content.id), next)
}

/* ------------------------------------------------------------------ *
 * Den felles veien inn og ut
 * ------------------------------------------------------------------ */

/**
 * Sekvensen endret av `edit`, som får alle nøkkelbildene og plassen til det
 * kommandoen virker i. En slide uten nøkkelbilder får det første i samme steg.
 * `targets` har målene, eller er `null` for en kommando uten.
 */
function runShortcut(
  presentation: Presentation,
  input: KeyframeShortcutInput,
  targets: Pick<ElementsInput, 'elementIds'> | null,
  edit: (keyframes: Keyframe[], at: number, tree: ElementTree) => Keyframe[],
): Result<Presentation> {
  const { slideId, into = 'new' } = input
  const keyframeId = input.keyframeId ?? undefined
  if (into !== 'new' && into !== 'this') {
    return err('INVALID_KEYFRAMES', 'Kommandoen virker enten i et nytt nøkkelbilde (new) eller i det valgte (this).', { slideId, into })
  }
  const id = input.id ?? newKeyframeId()
  let prepared: Result<Presentation> = ok(presentation)
  const before = findSlide(presentation, slideId)
  if (keyframeId === undefined && (!before || keyframeCount(before) === 0)) {
    prepared = insertKeyframe(presentation, { slideId, ...(into === 'this' ? { id } : {}) })
  }
  if (prepared.ok && into === 'new') prepared = insertKeyframe(prepared.value, { slideId, after: keyframeId, id })
  if (!prepared.ok) return prepared

  const slide = findSlide(prepared.value, slideId)
  if (!slide) return err('SLIDE_NOT_FOUND', 'Fant ikke sliden.', { slideId })
  const keyframes = [...slideKeyframes(slide)]
  const target = into === 'new' ? id : (keyframeId ?? keyframes.at(-1)?.id)
  const at = keyframes.findIndex((keyframe) => keyframe.id === target)
  if (at < 0) return err('KEYFRAME_NOT_FOUND', 'Fant ikke nøkkelbildet.', { slideId, keyframeId: target })

  const elements = slideElements(slide, prepared.value.theme)
  const refusal = targets === null ? null : elementIdsRefusal(slideId, elements, targets.elementIds)
  if (refusal) return refusal
  return setKeyframes(prepared.value, { slideId, keyframes: edit(keyframes, at, new ElementTree(elements)) })
}

/** `change` brukt fra og med plass `from`, i retningen `step`, så lenge `applies` gjelder. */
function changeRun(
  keyframes: Keyframe[],
  from: number,
  step: 1 | -1,
  applies: (keyframe: Keyframe) => boolean,
  change: (keyframe: Keyframe) => Keyframe,
): void {
  for (let index = from; index >= 0 && index < keyframes.length && applies(keyframes[index]); index += step) {
    keyframes[index] = change(keyframes[index])
  }
}

/* ------------------------------------------------------------------ *
 * Kommandoene
 * ------------------------------------------------------------------ */

function reveal(keyframes: Keyframe[], at: number, tree: ElementTree, elementIds: readonly ElementId[]): Keyframe[] {
  for (const id of tree.targets(elementIds)) {
    const visible = (keyframe: Keyframe): boolean => isShown(tree, keyframe, id)
    changeRun(keyframes, at - 1, -1, visible, (keyframe) => withOpacity(keyframe, id, 0))
    changeRun(keyframes, at, 1, (keyframe) => !visible(keyframe), (keyframe) => shown(tree, keyframe, id))
  }
  return keyframes
}

/** Elementene kommer frem i nøkkelbildet, og er skjult i de sammenhengende før det. */
export function revealElements(presentation: Presentation, input: ElementsInput): Result<Presentation> {
  return runShortcut(presentation, input, input, (keyframes, at, tree) => reveal(keyframes, at, tree, input.elementIds))
}

/** Elementene er skjult fra og med nøkkelbildet, til de uansett er skjult. */
export function hideElements(presentation: Presentation, input: ElementsInput): Result<Presentation> {
  return runShortcut(presentation, input, input, (keyframes, at, tree) => {
    for (const id of tree.targets(input.elementIds)) {
      changeRun(keyframes, at, 1, (keyframe) => isShown(tree, keyframe, id), (keyframe) => withOpacity(keyframe, id, 0))
    }
    return keyframes
  })
}

/** Objektene som er fremhevet når `id` er målet: det selv, det det er en del av, eller alt i gruppen. */
function highlighted(tree: ElementTree, id: ElementId): SlideElement[] {
  const contents = tree.groupContents(id)
  return contents.length > 0 ? contents : tree.path(id).filter(isObject)
}

/** Opasiteten til hvert synlige objekt satt av `opacity`. Det skjulte står urørt. */
function withObjectOpacity(tree: ElementTree, keyframe: Keyframe, opacity: (id: ElementId, own: number) => number): Keyframe {
  return tree.elements
    .filter((element) => isObject(element) && isShown(tree, keyframe, element.id))
    .reduce((next, { id }) => withOpacity(next, id, opacity(id, opacityOf(keyframe, id))), keyframe)
}

/** Målene står frem i nøkkelbildet, og alt annet synlig innhold er dempet. Andre nøkkelbilder er urørt. */
export function highlightElements(presentation: Presentation, input: ElementsInput): Result<Presentation> {
  return runShortcut(presentation, input, input, (keyframes, at, tree) => {
    const targets = tree.targets(input.elementIds)
    const visible = targets.reduce(
      (keyframe, id) => (isShown(tree, keyframe, id) ? keyframe : shown(tree, keyframe, id)),
      keyframes[at],
    )
    const kept = new Set(targets.flatMap((id) => highlighted(tree, id)).map((element) => element.id))
    keyframes[at] = withObjectOpacity(tree, visible, (id, own) => (kept.has(id) ? 1 : Math.min(own, HIGHLIGHT_REST_OPACITY)))
    return keyframes
  })
}

/** Alt synlig innhold har full opasitet i nøkkelbildet. Det skjulte forblir skjult. */
export function clearHighlight(presentation: Presentation, input: KeyframeShortcutInput): Result<Presentation> {
  return runShortcut(presentation, input, null, (keyframes, at, tree) => {
    keyframes[at] = withObjectOpacity(tree, keyframes[at], () => 1)
    return keyframes
  })
}

/** Om noe synlig innhold er dempet i nøkkelbildet, så `clearHighlight` har noe å gjøre. */
export function hasDimmedContent(elements: readonly SlideElement[], keyframe: Keyframe): boolean {
  const tree = new ElementTree(elements)
  return elements.some((element) => isObject(element) && opacityOf(keyframe, element.id) < 1 && isShown(tree, keyframe, element.id))
}

/**
 * Elementene avdekket ett om gangen etter det siste nøkkelbildet, i rekkefølgen
 * de er oppgitt. Utelatt: alt innhold på sliden i lesefølge.
 */
export function revealOneByOne(
  presentation: Presentation,
  input: { slideId: string; elementIds?: readonly ElementId[] },
): Result<Presentation> {
  const { slideId } = input
  const slide = findSlide(presentation, slideId)
  if (!slide) return err('SLIDE_NOT_FOUND', 'Fant ikke sliden.', { slideId })
  const elements = slideElements(slide, presentation.theme)
  const ids = input.elementIds === undefined ? elements.filter(isObject).map((element) => element.id) : input.elementIds
  if (input.elementIds === undefined && ids.length === 0) {
    return err('INVALID_KEYFRAMES', 'Sliden har ikke noe innhold å avdekke.', { slideId })
  }
  const refusal = elementIdsRefusal(slideId, elements, ids)
  if (refusal) return refusal
  return ids.reduce<Result<Presentation>>(
    (result, id) => (result.ok ? revealElements(result.value, { slideId, elementIds: [id] }) : result),
    ok(presentation),
  )
}
