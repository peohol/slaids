import type { ElementDef, ElementState, Preset, PresetFamily, Property } from './types'

export const PROPERTY_LABELS: Record<Property, string> = {
  opacity: 'Opasitet',
  offset: 'Forskyvning',
  align: 'Justering',
  panel: 'Oppe eller nede',
  text: 'Skrevet tekst',
  timing: 'Egen varighet og forløp',
}

const builtIn = (family: PresetFamily, name: string, state: ElementState, properties: Property[]): Preset => ({
  id: `${family}:${name}`,
  name,
  family,
  state,
  properties,
  builtIn: true,
})

const MOVES: [string, ElementState][] = [
  ['Normal', {}],
  ['Skjult', { opacity: 0 }],
  ['Dempet', { opacity: 80 }],
  ['Fremhevet', { y: -20 }],
  ['Før landing', { opacity: 0, y: -30 }],
  ['Før oppstigning', { opacity: 0, y: 30 }],
]

export const BUILT_IN_PRESETS: readonly Preset[] = [
  ...(['object', 'title'] as const).flatMap((family) => MOVES.map(([name, state]) => builtIn(family, name, state, ['opacity', 'offset']))),
  builtIn('title', 'Utenfor venstre', { opacity: 0, edge: 'left' }, ['opacity', 'offset']),
  builtIn('panel', 'Normal', {}, ['opacity', 'panel']),
  builtIn('panel', 'Trukket ned', { panel: 'down' }, ['panel']),
  builtIn('panel', 'Skjult', { opacity: 0 }, ['opacity']),
  builtIn('surface', 'Normal', {}, ['opacity']),
  builtIn('surface', 'Skjult', { opacity: 0 }, ['opacity']),
  builtIn('surface', 'Dempet', { opacity: 80 }, ['opacity']),
  builtIn('text', 'Normal', {}, ['opacity', 'text']),
  builtIn('text', 'Skjult', { opacity: 0 }, ['opacity']),
  builtIn('text', 'Uskrevet', { text: 'unwritten' }, ['text']),
  builtIn('text', 'Dempet', { opacity: 80 }, ['opacity']),
]

/** Innstillingene som passer for alle de valgte elementene. */
export function presetsFor(presets: readonly Preset[], elements: readonly ElementDef[]): Preset[] {
  return presets.filter((preset) => elements.every((element) => element.family === preset.family))
}
