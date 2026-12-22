import type { Preview } from '../store'

/** Måtene å forhåndsvise på, i rekkefølgen knappene står. */
export const PREVIEW_ACTIONS: readonly {
  id: string
  label: string
  title: string
  mode: Preview
  from: (index: number) => number
  enabled: (index: number, count: number) => boolean
}[] = [
  { id: 'transition', label: 'Vis overgang', title: 'Spill overgangen inn til dette nøkkelbildet', mode: 'transition', from: (index) => index - 1, enabled: (index) => index > 0 },
  { id: 'start', label: 'Spill fra start', title: 'Spill som i en presentasjon. Mellomrom eller piltastene går videre.', mode: 'sequence', from: () => 0, enabled: (_, count) => count > 1 },
  { id: 'here', label: 'Spill herfra', title: 'Spill som i en presentasjon, fra dette nøkkelbildet', mode: 'sequence', from: (index) => index, enabled: (index, count) => index < count - 1 },
  { id: 'all', label: 'Spill alt uten klikk', title: 'Spill hele sekvensen av seg selv', mode: 'unattended', from: () => 0, enabled: (_, count) => count > 1 },
]
