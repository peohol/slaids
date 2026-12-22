/**
 * Tilstanden til redigeringsflaten «Nøkkelbilder» som ikke er dokumentdata
 * (§ 24.2 J): sliden, valgt nøkkelbilde, valgte elementer, om scenen vises som
 * publikum ser den, og forhåndsvisningen som pågår.
 *
 * Scenen, kontrollene, filmstripen og hurtigvalgene deler denne ene butikken
 * og har ingen egne kopier av valget. Valgene er id-er, aldri plasser i en
 * liste, så de følger nøkkelbildet når det flyttes.
 *
 * `sync` holder valget gyldig mot dokumentet: forsvinner nøkkelbildet eller
 * elementet, for eksempel ved angring, velges det nærmeste som finnes.
 *
 * Høyde og sammenfolding deler flaten med temaet og står i `themeWorkspaceStore`.
 */

import { create } from 'zustand'
import { canHaveKeyframes, slideElements, type SlideElement } from '../../../domain/keyframes/elements'
import { shownElement } from '../../../domain/keyframes/levels'
import { slideKeyframes } from '../../../domain/keyframes/pose'
import type { MeasuredBoxes } from '../../../domain/keyframes/offsets'
import type { ElementId } from '../../../domain/keyframes/types'
import type { PresentationTheme, Slide } from '../../../domain/types'

/**
 * Forhåndsvisningene: overgangen inn til valgt nøkkelbilde, sekvensen fra
 * start, sekvensen fra valgt nøkkelbilde, og hele sekvensen uten trykk.
 */
export type KeyframePreview = 'transition' | 'from-start' | 'from-here' | 'unattended'

/** Det av sliden valget må stemme med. */
export interface KeyframeSnapshot {
  slideId: string
  /** Nøkkelbildenes id-er i rekkefølge; tom uten nøkkelbilder. */
  keyframes: readonly string[]
  elements: readonly Pick<SlideElement, 'id' | 'parentId' | 'sameAs'>[]
}

/** Sliden slik `sync` trenger den, eller `null` for en slide som ikke kan ha nøkkelbilder. */
export function keyframeSnapshot(slide: Slide, theme: PresentationTheme): KeyframeSnapshot | null {
  if (!canHaveKeyframes(slide)) return null
  return {
    slideId: slide.id,
    keyframes: slideKeyframes(slide).map((keyframe) => keyframe.id),
    elements: slideElements(slide, theme),
  }
}

export interface KeyframeWorkspaceState {
  slideId: string | null
  /** Valgt nøkkelbilde; `null` når sliden ikke har noen. */
  keyframeId: string | null
  /** Valgte elementer, i den rekkefølgen de ble valgt. */
  selection: readonly ElementId[]
  /** Scenen viser nøyaktig det publikum ser, uten omriss og markeringer. */
  audience: boolean
  /** Om hurtigkommandoene lager et nytt nøkkelbilde (`new`) eller endrer det valgte (`this`). */
  shortcutInto: 'new' | 'this'
  /** Elementet pekeren er over i stien eller i «Alle elementer»; scenen viser hvor det er. */
  pointed: ElementId | null
  /** Forhåndsvisningen som pågår. */
  preview: KeyframePreview | null
  /** Nøkkelbildet forhåndsvisningen er kommet til, så filmstripen kan følge den. `null` uten forhåndsvisning. */
  previewKeyframeId: string | null
  /** Teller avspillingene, så den samme kan startes på nytt mens den spilles. */
  previewRun: number
  /** Sliden slik den var ved forrige `sync`: der leses hva som var nærmest det som forsvant. */
  known: KeyframeSnapshot | null
  /**
   * Målene av det scenen har tegnet (§ 24.2 E), så kontrollene regner en kant om
   * til det samme tallet som et drag. Bare `useMeasuredElements` skriver dem.
   */
  measured: MeasuredBoxes

  /**
   * Stem valget av mot sliden som vises nå. En annen slide begynner på nytt på
   * sitt første nøkkelbilde; `null` er en side uten nøkkelbilder (avledede sider).
   */
  sync: (snapshot: KeyframeSnapshot | null) => void
  /**
   * Velg et nøkkelbilde, og stopp en forhåndsvisning. Med `slideId` gjelder
   * valget en slide som er i ferd med å åpnes, som når pil opp går til den
   * forrige slidens siste nøkkelbilde.
   */
  selectKeyframe: (keyframeId: string, slideId?: string) => void
  select: (elements: readonly ElementId[]) => void
  point: (element: ElementId | null) => void
  setAudience: (audience: boolean) => void
  setShortcutInto: (into: 'new' | 'this') => void
  play: (preview: KeyframePreview) => void
  /** Avspilleren er kommet til dette nøkkelbildet. */
  reach: (keyframeId: string) => void
  /** Stopp forhåndsvisningen. Med `here` blir nøkkelbildet den var kommet til, valgt. */
  stop: (here?: boolean) => void
}

const STOPPED = { preview: null, previewKeyframeId: null }
const FRESH = { keyframeId: null, selection: [] as readonly ElementId[], pointed: null, ...STOPPED, known: null }

export const useKeyframeWorkspace = create<KeyframeWorkspaceState>((set, get) => ({
  slideId: null,
  ...FRESH,
  audience: false,
  shortcutInto: 'new',
  previewRun: 0,
  measured: new Map(),

  sync: (snapshot) => {
    if (!snapshot) {
      if (get().slideId !== null) set({ slideId: null, ...FRESH })
      return
    }
    const state = get()
    const same = state.slideId === snapshot.slideId
    if (same && state.known === snapshot) return
    const { keyframeId, selection, known } = same ? state : FRESH
    set({
      slideId: snapshot.slideId,
      keyframeId: nearestKeyframe(keyframeId, known?.keyframes ?? [], snapshot.keyframes),
      selection: survivingSelection(selection, known?.elements ?? [], snapshot.elements),
      // Det som pekes på, kan være borte.
      pointed: null,
      // Endres sliden under en forhåndsvisning, er det ikke lenger den som spilles.
      ...STOPPED,
      known: snapshot,
    })
  },
  selectKeyframe: (keyframeId, slideId) => {
    const other = slideId !== undefined && slideId !== get().slideId
    set(other ? { slideId, ...FRESH, keyframeId } : { keyframeId, ...STOPPED })
  },
  select: (elements) => set({ selection: [...new Set(elements)] }),
  point: (pointed) => {
    if (get().pointed !== pointed) set({ pointed })
  },
  setAudience: (audience) => set({ audience }),
  setShortcutInto: (shortcutInto) => set({ shortcutInto }),
  play: (preview) => {
    const { keyframeId, previewRun } = get()
    if (keyframeId !== null) set({ preview, previewRun: previewRun + 1, previewKeyframeId: null, pointed: null })
  },
  reach: (previewKeyframeId) => {
    if (get().preview !== null) set({ previewKeyframeId })
  },
  stop: (here = false) => {
    const { previewKeyframeId, keyframeId } = get()
    set({ ...STOPPED, keyframeId: here && previewKeyframeId !== null ? previewKeyframeId : keyframeId })
  },
}))

/**
 * Nøkkelbildet som skal være valgt: det samme når det finnes, ellers det
 * nærmeste av dem som stod rundt det. Det foregående går foran det neste, så et
 * angret nytt nøkkelbilde gir tilbake det det ble laget fra.
 */
export function nearestKeyframe(selected: string | null, before: readonly string[], after: readonly string[]): string | null {
  if (after.length === 0) return null
  if (selected === null) return after[0]
  if (after.includes(selected)) return selected
  const at = before.indexOf(selected)
  if (at < 0) return after[0]
  for (let distance = 1; distance < before.length; distance += 1) {
    const near = [before[at - distance], before[at + distance]].find((id) => id !== undefined && after.includes(id))
    if (near !== undefined) return near
  }
  // Hele sekvensen er byttet ut: samme plass i den nye.
  return after[Math.min(at, after.length - 1)]
}

/**
 * De valgte elementene slik flaten viser dem nå. Er ett borte, trer det
 * nærmeste nivået rundt det inn, og er ett blitt samme objekt som et annet
 * (det siste delfeltet i en beholder), er det det andre som er valgt.
 */
export function survivingSelection(
  selection: readonly ElementId[],
  before: KeyframeSnapshot['elements'],
  after: KeyframeSnapshot['elements'],
): readonly ElementId[] {
  const now = new Map(after.map((element) => [element.id, element]))
  const parents = new Map(before.map((element) => [element.id, element.parentId]))
  const kept = selection.flatMap((id) => {
    let current: ElementId | null = id
    while (current !== null && !now.has(current)) current = parents.get(current) ?? null
    return current === null ? [] : [shownElement(now, current)]
  })
  return [...new Set(kept)]
}
