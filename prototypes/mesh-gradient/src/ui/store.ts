/**
 * Tilstanden i prototypens grensesnitt. Gradientene selv er rene definisjoner
 * fra motoren; her bor bare hva som vises og velges. Alle endringer av
 * gradienten går gjennom motorens rene funksjoner.
 */

import { create } from 'zustand'
import {
  GRID_LIMITS,
  cloneDocument,
  defaultAnimatedDocument,
  defaultAnimation,
  defaultStaticDocument,
  documentName,
  frameToMesh,
  mapNode,
  randomSeed,
  resizeDocument,
  resizeGrid,
  type AnimationSettings,
  type MeshFrame,
  type MeshGradient,
  type MeshGradientDocument,
  type TargetGamut,
} from '../../../../src/domain/mesh'

export type Mode = 'static' | 'animated'

export const ASPECTS = [
  { id: '16:9', label: '16 : 9', ratio: 16 / 9 },
  { id: '4:3', label: '4 : 3', ratio: 4 / 3 },
  { id: '1:1', label: '1 : 1', ratio: 1 },
  { id: '9:16', label: '9 : 16', ratio: 9 / 16 },
  { id: 'fill', label: 'Fyll', ratio: null },
] as const
export type AspectId = (typeof ASPECTS)[number]['id']

export interface ViewOptions {
  grid: boolean
  nodes: boolean
  handles: boolean
}

export interface Notice {
  text: string
  kind: 'info' | 'error'
  id: number
}

interface State {
  mode: Mode
  docs: Record<Mode, MeshGradientDocument>
  selected: number | null
  view: ViewOptions
  playing: boolean
  aspect: AspectId
  notice: Notice | null
  /** Øker når avspillingsklokken skal nullstilles (ny gradient, nytt seed …). */
  clockEpoch: number
  /** Fargerommet forhåndsvisningen faktisk tegner i. */
  gamut: TargetGamut

  setGamut(gamut: TargetGamut): void
  setMode(mode: Mode): void
  /** Erstatter gradienten i gjeldende modus. */
  setDocument(doc: MeshGradientDocument, options?: { resetClock?: boolean }): void
  updateMesh(update: (mesh: MeshGradient) => MeshGradient): void
  updateAnimation(update: (animation: AnimationSettings) => AnimationSettings): void
  rename(name: string): void
  /** Endrer antall rader og kolonner; punktregler som ikke kan følge med, fjernes med beskjed. */
  resize(rows: number, cols: number): void
  select(index: number | null): void
  setView(view: Partial<ViewOptions>): void
  setPlaying(playing: boolean): void
  setAspect(aspect: AspectId): void
  notify(text: string, kind?: Notice['kind']): void
  newSeed(): void
  /** Gjør gjeldende statiske gradient om til grunntilstand for animasjonen. */
  animateStatic(): void
  /** Fryser et animert bilde til en statisk gradient og bytter til statisk modus. */
  freezeToStatic(frame: MeshFrame): void
}

let noticeId = 0

export const useStore = create<State>((set, get) => ({
  mode: 'static',
  docs: { static: defaultStaticDocument(), animated: defaultAnimatedDocument() },
  selected: null,
  view: { grid: true, nodes: true, handles: true },
  playing: true,
  aspect: '16:9',
  notice: null,
  clockEpoch: 0,
  gamut: 'srgb',

  setGamut: (gamut) => set({ gamut }),
  setMode: (mode) => set({ mode, selected: null }),
  setDocument: (doc, options) =>
    set((s) => {
      // Et valgt punkt beholdes bare når rutenettet har samme form (se `resize` for endret form).
      const before = s.docs[s.mode].mesh
      const sameGrid = before.rows === doc.mesh.rows && before.cols === doc.mesh.cols
      return {
        docs: { ...s.docs, [s.mode]: doc },
        selected: sameGrid ? s.selected : null,
        clockEpoch: options?.resetClock ? s.clockEpoch + 1 : s.clockEpoch,
      }
    }),
  updateMesh: (update) => {
    const doc = get().docs[get().mode]
    get().setDocument({ ...doc, mesh: update(doc.mesh) })
  },
  updateAnimation: (update) => {
    const doc = get().docs[get().mode]
    if (!doc.animation) return
    get().setDocument({ ...doc, animation: update(doc.animation) })
  },
  rename: (name) => {
    const doc = get().docs[get().mode]
    get().setDocument({ ...doc, name: documentName(name) })
  },
  resize: (rows, cols) => {
    const before = get().docs[get().mode].mesh
    const { selected } = get()
    const { document, dropped } = resizeDocument(get().docs[get().mode], rows, cols)
    get().setDocument(document)
    // Det valgte punktet følger med etter samme regel som punktreglene, ellers velges ingenting.
    const mapped = selected === null ? null : mapNode(Math.floor(selected / before.cols), selected % before.cols, before, document.mesh)
    set({ selected: mapped ? mapped.row * document.mesh.cols + mapped.col : null })
    if (dropped > 0) {
      get().notify(
        dropped === 1
          ? 'Ett punkt med egne fargeregler finnes ikke lenger, så regelen er fjernet.'
          : `${dropped} punkter med egne fargeregler finnes ikke lenger, så reglene er fjernet.`,
      )
    }
  },
  select: (selected) => set({ selected }),
  setView: (view) => set((s) => ({ view: { ...s.view, ...view } })),
  setPlaying: (playing) => set({ playing }),
  setAspect: (aspect) => set({ aspect }),
  notify: (text, kind = 'info') => set({ notice: { text, kind, id: ++noticeId } }),
  newSeed: () => {
    get().updateAnimation((a) => ({ ...a, seed: randomSeed() }))
    set((s) => ({ clockEpoch: s.clockEpoch + 1 }))
  },
  animateStatic: () => {
    const { docs, notify } = get()
    const source = cloneDocument(docs.static)
    const max = GRID_LIMITS.animated.max
    let mesh = source.mesh
    if (mesh.rows > max || mesh.cols > max) {
      mesh = resizeGrid(mesh, Math.min(max, mesh.rows), Math.min(max, mesh.cols))
      notify(`Animasjon bruker høyst ${max} × ${max} punkter, så rutenettet er forenklet.`)
    }
    // Innstillingene for hele gradienten beholdes. Punktreglene hørte til en
    // annen grunnstruktur, så de tas ikke med.
    const previous = docs.animated.animation ?? defaultAnimation(randomSeed())
    const animation = { ...previous, overrides: {} }
    if (Object.keys(previous.overrides).length > 0) {
      notify('Punktreglene fra forrige animasjon er ikke tatt med, fordi rutenettet er nytt.')
    }
    set((s) => ({
      mode: 'animated',
      selected: null,
      playing: true,
      clockEpoch: s.clockEpoch + 1,
      docs: { ...s.docs, animated: { ...source, mesh, animation } },
    }))
  },
  freezeToStatic: (frame) => {
    const { docs } = get()
    const animated = docs.animated
    const mesh = frameToMesh(frame, animated.mesh)
    set((s) => ({
      mode: 'static',
      selected: null,
      playing: false,
      docs: { ...s.docs, static: { ...cloneDocument(animated), name: documentName(animated.name, ' (fryst)'), mesh, animation: null } },
    }))
    get().notify('Bildet er overført til statisk modus. Der kan du redigere det videre.')
  },
}))

export function useCurrentDocument(): MeshGradientDocument {
  return useStore((s) => s.docs[s.mode])
}
