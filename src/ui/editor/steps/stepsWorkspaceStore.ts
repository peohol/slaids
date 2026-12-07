/**
 * Tilstanden til arbeidsflaten «Presentasjonstrinn» (§ 24.1 I) som ikke er
 * dokumentdata: hvilken rad i trinnlisten som er valgt (og dermed forhåndsvises
 * på scenen), hvilke mål som er markert på sliden, om scenen viser det
 * publikum ser, og om sekvensen spilles av.
 *
 * Alt gjelder én slide. Blar personen til en annen, begynner flaten på nytt
 * med utgangstilstanden og ingen markering (`forSlide`), så en markering aldri
 * kan peke på elementer på en side som ikke vises.
 *
 * Høyde, sammenfolding og kikk deler flaten med temaet og står i
 * `themeWorkspaceStore`.
 */

import { create } from 'zustand'

export interface StepsWorkspaceState {
  /** Sliden radene og markeringen gjelder. */
  slideId: string | null
  /** Valgt rad: 0 er utgangstilstanden, k er tilstanden etter trinn k. */
  row: number
  /** Raden før den siste endringen: avspillingen animerer fra den til `row` når de er naboer. */
  from: number
  /** Mål markert på sliden: innholds-id-er og delingsnoders id-er, i den rekkefølgen de ble valgt. */
  targets: readonly string[]
  /**
   * Et trykk på sliden legger til eller tar bort i stedet for å bytte ut
   * markeringen – det Shift gjør med mus og tastatur, for en finger.
   */
  multi: boolean
  /** Scenen viser bare det publikum ser: skjulte elementer tegnes ikke engang som omriss. */
  audience: boolean
  /** «Spill av»: scenen går gjennom sekvensen med animasjon, styrt med neste/forrige. */
  playing: boolean

  /** Knytt tilstanden til sliden som vises; en annen slide begynner på nytt. */
  forSlide: (slideId: string | null) => void
  selectRow: (row: number) => void
  /** Erstatt markeringen, eller legg til / ta bort ett mål (`toggle`, Shift eller avkrysning). */
  setTargets: (targets: readonly string[]) => void
  toggleTarget: (target: string) => void
  clearTargets: () => void
  setMulti: (multi: boolean) => void
  setAudience: (audience: boolean) => void
  setPlaying: (playing: boolean) => void
}

/**
 * Merker «Spill av»-knappen i flatens hode, så scenen kan gi den fokus igjen
 * når avspillingen stoppes fra merket (der «Stopp»-knappen forsvinner).
 */
export const STEPS_PLAY_ATTRIBUTE = 'data-steps-play'

const FRESH = { row: 0, from: 0, targets: [] as readonly string[], playing: false }

export const useStepsWorkspace = create<StepsWorkspaceState>((set, get) => ({
  slideId: null,
  ...FRESH,
  audience: false,
  multi: false,

  forSlide: (slideId) => {
    if (get().slideId !== slideId) set({ slideId, ...FRESH })
  },
  selectRow: (row) => set({ from: get().row, row: Math.max(0, Math.round(row)) }),
  setTargets: (targets) => set({ targets: [...new Set(targets)] }),
  toggleTarget: (target) => {
    const current = get().targets
    set({ targets: current.includes(target) ? current.filter((id) => id !== target) : [...current, target] })
  },
  clearTargets: () => set({ targets: [] }),
  setMulti: (multi) => set({ multi }),
  setAudience: (audience) => set({ audience }),
  setPlaying: (playing) => set({ playing }),
}))
