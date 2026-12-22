/** Rene endringer av en slides nøkkelbilder. Ingen av dem rører sliden selv. */

import { createId } from '../../../../src/domain/ids'
import { isWithin, outermost, pathTo, revealOrder, type ElementTree } from './elements'
import { DEFAULT_TRANSITION, type ElementState, type Keyframe, type Property } from './types'

export type Keyframes = readonly Keyframe[]

/** Feltene hver egenskap eier i en elementtilstand. */
const FIELDS: Record<Property, readonly (keyof ElementState)[]> = {
  opacity: ['opacity'],
  offset: ['x', 'y', 'edge'],
  align: ['align'],
  panel: ['panel'],
  text: ['text'],
  timing: ['timing'],
}

export function newKeyframe(from?: Keyframe): Keyframe {
  return { id: createId('kf'), states: from?.states ?? {}, ...DEFAULT_TRANSITION }
}

export function withKeyframe(frames: Keyframes, index: number, change: (keyframe: Keyframe) => Keyframe): Keyframes {
  return frames.map((keyframe, i) => (i === index ? change(keyframe) : keyframe))
}

/** Et nytt nøkkelbilde på plassen `index`, med tilstanden fra det foregående (eller det første). */
export function insertKeyframe(frames: Keyframes, index: number): Keyframes {
  const created = newKeyframe(frames[Math.max(0, index - 1)])
  return [...frames.slice(0, index), created, ...frames.slice(index)]
}

/** En kopi rett etter, med de samme overgangsinnstillingene. */
export function duplicateKeyframe(frames: Keyframes, index: number): Keyframes {
  return [...frames.slice(0, index + 1), { ...frames[index], id: createId('kf') }, ...frames.slice(index + 1)]
}

export function deleteKeyframe(frames: Keyframes, index: number): Keyframes {
  return frames.filter((_, i) => i !== index)
}

export function moveKeyframe(frames: Keyframes, from: number, to: number): Keyframes {
  const rest = frames.filter((_, index) => index !== from)
  return [...rest.slice(0, to), frames[from], ...rest.slice(to)]
}

/** Uten felt som bare sier det ordinære, så en tilbakestilt egenskap ikke etterlater seg noe. */
function tidy(state: ElementState): ElementState | null {
  const out: ElementState = { ...state }
  if (out.opacity === 100) delete out.opacity
  if (!out.x) delete out.x
  if (!out.y) delete out.y
  if (out.timing && Object.values(out.timing).every((value) => value === undefined)) delete out.timing
  for (const key of Object.keys(out) as (keyof ElementState)[]) if (out[key] === undefined) delete out[key]
  return Object.keys(out).length > 0 ? out : null
}

function withState(keyframe: Keyframe, id: string, change: (state: ElementState) => ElementState): Keyframe {
  const states = { ...keyframe.states }
  const next = tidy(change(states[id] ?? {}))
  if (next) states[id] = next
  else delete states[id]
  return { ...keyframe, states }
}

/** Sett én egenskap; alt annet om elementet står urørt. */
export function setProperty(keyframe: Keyframe, id: string, property: Property, value: ElementState): Keyframe {
  return withState(keyframe, id, (state) => {
    const next: Record<string, unknown> = { ...state }
    for (const field of FIELDS[property]) next[field] = value[field]
    return next as ElementState
  })
}

export function setOpacity(keyframe: Keyframe, id: string, opacity: number): Keyframe {
  return setProperty(keyframe, id, 'opacity', { opacity })
}

export function stateOf(keyframe: Keyframe | undefined, id: string): ElementState {
  return keyframe?.states[id] ?? {}
}

export function opacityOf(keyframe: Keyframe | undefined, id: string): number {
  return stateOf(keyframe, id).opacity ?? 100
}

export type Scope = 'following' | 'all'

/** Bruk verdien én egenskap har i nøkkelbildet `index`, på flere nøkkelbilder. Bare den egenskapen. */
export function spreadProperty(frames: Keyframes, index: number, ids: readonly string[], property: Property, scope: Scope): Keyframes {
  return frames.map((keyframe, i) => {
    if (i === index || (scope === 'following' && i < index)) return keyframe
    return ids.reduce((result, id) => setProperty(result, id, property, stateOf(frames[index], id)), keyframe)
  })
}

/* ------------------------------------------------------------------ *
 * Hurtigkommandoer
 * ------------------------------------------------------------------ */

export const HIGHLIGHT_DIM = 30

export interface CommandResult {
  frames: Keyframes
  /** Nøkkelbildet som skal vises etterpå. */
  index: number
}

/** Der kommandoen skal virke: i et nytt nøkkelbilde etter `index`, eller i det som står der. */
function target(frames: Keyframes, index: number, inNew: boolean): CommandResult {
  if (frames.length === 0) frames = [newKeyframe()]
  return inNew ? { frames: insertKeyframe(frames, index + 1), index: index + 1 } : { frames, index }
}

/** Samlet opasitet: elementet og alt det ligger i. */
export function shownOpacity(keyframe: Keyframe | undefined, tree: ElementTree, id: string): number {
  return pathTo(tree, id).reduce((product, element) => (product * opacityOf(keyframe, element.id)) / 100, 100)
}

/**
 * Få fram akkurat dette elementet. Er noe rundt det skjult, flyttes skjulingen
 * ned til søsknene, så ikke hele gruppen kommer fram med det.
 */
function show(keyframe: Keyframe, tree: ElementTree, id: string): Keyframe {
  const path = pathTo(tree, id)
  let result = keyframe
  path.slice(0, -1).forEach((outer, level) => {
    if (opacityOf(result, outer.id) > 0) return
    result = setOpacity(result, outer.id, 100)
    for (const child of outer.children) if (child !== path[level + 1].id) result = setOpacity(result, child, 0)
  })
  return opacityOf(result, id) === 0 ? setOpacity(result, id, 100) : result
}

/**
 * Gjør endringen i nøkkelbildet `from` og i de sammenhengende etter det, så lenge
 * `applies` gjelder. Skifter som allerede er laget lenger ut, består dermed.
 */
function changeRun(frames: Keyframes, from: number, applies: (keyframe: Keyframe) => boolean, change: (keyframe: Keyframe) => Keyframe): Keyframes {
  const stop = frames.findIndex((keyframe, i) => i >= from && !applies(keyframe))
  return frames.map((keyframe, i) => (i >= from && (stop === -1 || i < stop) ? change(keyframe) : keyframe))
}

/**
 * Vis elementene fra nøkkelbildet kommandoen virker i, og fram til de uansett
 * vises. Er de synlige rett før, betyr «avdekk» at de skal komme fram her: da
 * skjules de i den sammenhengende rekken av nøkkelbilder foran der de vises.
 */
export function revealIn(frames: Keyframes, index: number, tree: ElementTree, ids: readonly string[], inNew: boolean): CommandResult {
  const at = target(frames, index, inNew)
  let result = [...at.frames]
  for (const id of ids) {
    for (let i = at.index - 1; i >= 0 && shownOpacity(result[i], tree, id) > 0; i--) result[i] = setOpacity(result[i], id, 0)
    result = [...changeRun(result, at.index, (keyframe) => shownOpacity(keyframe, tree, id) === 0, (keyframe) => show(keyframe, tree, id))]
  }
  return { index: at.index, frames: result }
}

/** Skjul elementene her, og fram til de uansett er skjult. */
export function hideIn(frames: Keyframes, index: number, tree: ElementTree, ids: readonly string[], inNew: boolean): CommandResult {
  const at = target(frames, index, inNew)
  return {
    index: at.index,
    frames: ids.reduce(
      (result, id) => changeRun(result, at.index, (keyframe) => shownOpacity(keyframe, tree, id) > 0, (keyframe) => setOpacity(keyframe, id, 0)),
      at.frames,
    ),
  }
}

/** Om elementet er blant, inni eller rundt `ids`. */
const isRelated = (tree: ElementTree, id: string, ids: readonly string[]): boolean =>
  ids.some((other) => isWithin(tree, id, other) || isWithin(tree, other, id))

/** Fjern dempingen fra en tidligere fremheving på objektene som `include` godtar. */
const undim = (keyframe: Keyframe, tree: ElementTree, include: (id: string) => boolean = () => true): Keyframe =>
  revealOrder(tree)
    .filter((id) => include(id) && opacityOf(keyframe, id) === HIGHLIGHT_DIM)
    .reduce((result, id) => setOpacity(result, id, 100), keyframe)

/** Demp alt annet innhold. En tidligere fremheving erstattes; skjulte elementer forblir skjult. */
export function highlightIn(frames: Keyframes, index: number, tree: ElementTree, ids: readonly string[], inNew: boolean): CommandResult {
  const at = target(frames, index, inNew)
  const kept = outermost(tree, ids)
  const related = (id: string) => isRelated(tree, id, kept)
  const lifted = kept.reduce((result, id) => setOpacity(result, id, 100), undim(at.frames[at.index], tree, related))
  const dimmed = revealOrder(tree)
    .filter((id) => !related(id) && opacityOf(lifted, id) > HIGHLIGHT_DIM)
    .reduce((result, id) => setOpacity(result, id, HIGHLIGHT_DIM), lifted)
  return { index: at.index, frames: withKeyframe(at.frames, at.index, () => dimmed) }
}

export function isHighlighted(keyframe: Keyframe | undefined, tree: ElementTree): boolean {
  return revealOrder(tree).some((id) => opacityOf(keyframe, id) === HIGHLIGHT_DIM)
}

export function clearHighlightIn(frames: Keyframes, index: number, tree: ElementTree, inNew: boolean): CommandResult {
  const at = target(frames, index, inNew)
  return { index: at.index, frames: withKeyframe(at.frames, at.index, (keyframe) => undim(keyframe, tree)) }
}

/** Hele sekvensen «ett om gangen»: først er alle skjult, så kommer de ett for ett. */
export function revealOneByOne(ids: readonly string[]): Keyframes {
  return Array.from({ length: ids.length + 1 }, (_, shown) =>
    ids.reduce((keyframe, id, i) => (i < shown ? keyframe : setOpacity(keyframe, id, 0)), newKeyframe()),
  )
}
