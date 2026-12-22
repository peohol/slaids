/**
 * Prototypens tilstand. Alt ligger i minnet: en ny innlasting begynner på nytt,
 * og ingenting når appens lagring.
 */

import { create } from 'zustand'
import type { PresentationTheme, Slide } from '../../../src/domain/types'
import { createId } from '../../../src/domain/ids'
import { createDemo, type Demo } from './model/deck'
import { elementsOf, outermost } from './model/elements'
import {
  clearHighlightIn,
  deleteKeyframe,
  duplicateKeyframe,
  hideIn,
  highlightIn,
  insertKeyframe,
  moveKeyframe,
  newKeyframe,
  revealIn,
  revealOneByOne,
  setProperty,
  spreadProperty,
  stateOf,
  withKeyframe,
  type CommandResult,
  type Keyframes,
  type Scope,
} from './model/keyframes'
import { BUILT_IN_PRESETS } from './model/presets'
import type { ElementState, Keyframe, Preset, Property } from './model/types'

interface Doc {
  deck: Demo['deck']
  keyframes: Readonly<Record<string, Keyframes>>
  presets: readonly Preset[]
}

interface Snapshot {
  doc: Doc
  slideId: string
  index: number
}

export type Preview = 'transition' | 'sequence' | 'unattended'
export type QuickCommand = 'reveal' | 'hide' | 'highlight' | 'clear'

export interface PrototypeState extends Snapshot {
  places: Demo['places']
  past: readonly Snapshot[]
  future: readonly Snapshot[]
  /** Endringer med samme nøkkel rett etter hverandre er ett angresteg: et drag i en glidebryter. */
  gesture: string | null
  /** I rekkefølgen de ble valgt. */
  selection: readonly string[]
  /** Arbeidsflaten er foldet ut. Foldet sammen vises sliden som vanlig. */
  open: boolean
  height: number
  audience: boolean
  preview: { mode: Preview; from: number } | null
  /** Nøkkelbildet forhåndsvisningen står på nå. */
  previewIndex: number
  presenting: boolean
  guide: boolean
  commandInNew: boolean
  /** Elementet pekeren står over i stien eller i «Alle elementer». */
  pointed: string | null

  selectSlide(slideId: string, index?: number): void
  selectKeyframe(index: number): void
  select(ids: readonly string[]): void
  toggle(id: string): void
  set(patch: Partial<Pick<PrototypeState, 'open' | 'height' | 'audience' | 'presenting' | 'guide' | 'commandInNew' | 'previewIndex' | 'pointed'>>): void
  startPreview(mode: Preview, from?: number): void
  stopPreview(index?: number): void
  undo(): void
  redo(): void
  endGesture(): void
  reset(): void

  setTheme(patch: Partial<PresentationTheme>): void
  start(): void
  insert(index: number): void
  duplicate(index: number): void
  remove(index: number): void
  move(from: number, to: number): void
  clearAll(): void
  revealAll(ids: readonly string[]): void
  setTransition(index: number, patch: Partial<Omit<Keyframe, 'id' | 'states'>>, gesture?: string): void
  /** Endre én egenskap på flere elementer i nøkkelbildet som redigeres. */
  setValues(property: Property, values: ReadonlyMap<string, ElementState>, gesture?: string): void
  spread(property: Property, scope: Scope): void
  command(command: QuickCommand): void
  applyPreset(preset: Preset): void
  savePreset(preset: Omit<Preset, 'id'> & { id?: string }): void
  deletePreset(id: string): void
}

export const NO_KEYFRAMES: Keyframes = []
const HISTORY_LIMIT = 200

export const slideOf = (state: Pick<PrototypeState, 'doc' | 'slideId'>): Slide =>
  state.doc.deck.slides.find((slide) => slide.id === state.slideId) ?? state.doc.deck.slides[0]
export const framesOf = (state: Pick<PrototypeState, 'doc' | 'slideId'>): Keyframes =>
  state.doc.keyframes[state.slideId] ?? NO_KEYFRAMES
export const allPresets = (doc: Doc): Preset[] => [...BUILT_IN_PRESETS, ...doc.presets]

function initial(): Pick<PrototypeState, 'doc' | 'places' | 'slideId' | 'index'> {
  const { deck, keyframes, places } = createDemo()
  return { doc: { deck, keyframes, presets: [] }, places, slideId: places.reveal, index: 0 }
}

export const usePrototype = create<PrototypeState>()((set, get) => {
  /** Alle endringer går her: ett angresteg, eller en fortsettelse av bevegelsen som pågår. */
  const commit = (doc: Doc, index = get().index, gesture: string | null = null): void => {
    const { doc: before, slideId, index: from, past, gesture: running } = get()
    if (doc === before) return
    const continues = gesture !== null && gesture === running
    set({
      doc,
      index,
      gesture,
      past: continues ? past : [...past, { doc: before, slideId, index: from }].slice(-HISTORY_LIMIT),
      future: [],
    })
  }
  const write = (frames: Keyframes, index?: number, gesture?: string): void => {
    const { doc, slideId } = get()
    const keyframes = { ...doc.keyframes }
    if (frames.length > 0) keyframes[slideId] = frames
    else delete keyframes[slideId]
    const last = Math.max(0, frames.length - 1)
    commit({ ...doc, keyframes }, Math.min(index ?? get().index, last), gesture)
  }
  /** Nøkkelbildene, med det første opprettet om sliden ikke har noen ennå. */
  const frames = (): Keyframes => {
    const current = framesOf(get())
    return current.length > 0 ? current : [newKeyframe()]
  }
  const travel = (from: 'past' | 'future'): void => {
    const state = get()
    const snapshot = state[from].at(-1)
    if (!snapshot) return
    const here = { doc: state.doc, slideId: state.slideId, index: state.index }
    const known = elementsOf(slideOf(snapshot))
    set({
      ...snapshot,
      past: from === 'past' ? state.past.slice(0, -1) : [...state.past, here],
      future: from === 'past' ? [...state.future, here] : state.future.slice(0, -1),
      gesture: null,
      preview: null,
      selection: state.selection.filter((id) => known.has(id)),
    })
  }

  return {
    ...initial(),
    past: [],
    future: [],
    gesture: null,
    selection: [],
    open: true,
    height: 274,
    audience: false,
    preview: null,
    previewIndex: 0,
    presenting: false,
    guide: true,
    commandInNew: true,
    pointed: null,

    selectSlide: (slideId, index = 0) => set({ slideId, index, selection: [], preview: null, gesture: null }),
    selectKeyframe: (index) => set({ index, preview: null, gesture: null, open: true }),
    select: (selection) => set({ selection, gesture: null }),
    toggle: (id) =>
      set(({ selection }) => ({
        selection: selection.includes(id) ? selection.filter((other) => other !== id) : [...selection, id],
        gesture: null,
      })),
    set: (patch) => set(patch),
    startPreview: (mode, from = get().index) => {
      set({ preview: { mode, from }, previewIndex: from, open: true })
    },
    stopPreview: (index) => set((state) => ({ preview: null, index: index ?? state.index })),
    undo: () => travel('past'),
    redo: () => travel('future'),
    endGesture: () => set({ gesture: null }),
    reset: () => set({ ...initial(), past: [], future: [], selection: [], preview: null, gesture: null, open: true }),

    setTheme: (patch) => {
      const { doc } = get()
      commit({ ...doc, deck: { ...doc.deck, theme: { ...doc.deck.theme, ...patch } } })
    },
    start: () => write([newKeyframe()], 0),
    insert: (index) => write(insertKeyframe(framesOf(get()), index), index),
    duplicate: (index) => write(duplicateKeyframe(framesOf(get()), index), index + 1),
    remove: (index) => {
      const { index: current } = get()
      write(deleteKeyframe(framesOf(get()), index), current > index || current === index ? Math.max(0, current - 1) : current)
    },
    move: (from, to) => {
      if (from !== to) write(moveKeyframe(framesOf(get()), from, to), to)
    },
    clearAll: () => write([], 0),
    revealAll: (ids) => write(revealOneByOne(ids), 0),
    setTransition: (index, patch, gesture) =>
      write(
        withKeyframe(framesOf(get()), index, (keyframe) => ({ ...keyframe, ...patch })),
        undefined,
        gesture,
      ),
    setValues: (property, values, gesture) => {
      const { index } = get()
      write(
        withKeyframe(frames(), index, (keyframe) =>
          [...values].reduce((result, [id, value]) => setProperty(result, id, property, value), keyframe),
        ),
        index,
        gesture,
      )
    },
    spread: (property, scope) => write(spreadProperty(framesOf(get()), get().index, get().selection, property, scope)),
    command: (command) => {
      const { index, selection, commandInNew: inNew } = get()
      const tree = elementsOf(slideOf(get()))
      const ids = outermost(tree, selection)
      const run: Record<QuickCommand, () => CommandResult> = {
        reveal: () => revealIn(framesOf(get()), index, tree, ids, inNew),
        hide: () => hideIn(framesOf(get()), index, tree, ids, inNew),
        highlight: () => highlightIn(framesOf(get()), index, tree, ids, inNew),
        clear: () => clearHighlightIn(framesOf(get()), index, tree, inNew),
      }
      const result = run[command]()
      write(result.frames, result.index)
    },
    applyPreset: (preset) => {
      const { index, selection } = get()
      write(
        withKeyframe(frames(), index, (keyframe) =>
          selection.reduce(
            (result, id) => preset.properties.reduce((next, property) => setProperty(next, id, property, preset.state), result),
            keyframe,
          ),
        ),
        index,
      )
    },
    savePreset: ({ id = createId('hurtig'), ...preset }) => {
      const { doc } = get()
      const saved = { ...preset, id }
      const exists = doc.presets.some((other) => other.id === id)
      commit({ ...doc, presets: exists ? doc.presets.map((other) => (other.id === id ? saved : other)) : [...doc.presets, saved] })
    },
    deletePreset: (id) => {
      const { doc } = get()
      commit({ ...doc, presets: doc.presets.filter((preset) => preset.id !== id) })
    },
  }
})

/** Tilstanden til hvert valgte element i nøkkelbildet som redigeres. */
export function selectedStates(state: PrototypeState): ElementState[] {
  const keyframe = framesOf(state)[state.index]
  return state.selection.map((id) => stateOf(keyframe, id))
}
