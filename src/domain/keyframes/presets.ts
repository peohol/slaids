/**
 * Hurtiginnstillinger: navngitte verdier som kopieres til et element når de
 * brukes (§ 24.2 K).
 *
 * Et fraværende felt er «omfattes ikke», og ordinære verdier skrives ut. De
 * innebygde står her og aldri i dokumentet; presentasjonens egne ligger i
 * `keyframePresets` og endres med kommandoene i `commands/keyframePresets.ts`.
 */

import type { SlideElement } from './elements'
import { propertyOwner } from './levels'
import { BUILT_IN_PRESET_ID_PREFIX, ELEMENT_PROPERTIES } from './model'
import type { ElementClass, ElementId, ElementProperty, ElementValues, KeyframePreset, SlidePose } from './types'

type Named = readonly [slug: string, name: string, values: ElementValues]

const BUILT_IN: Readonly<Record<ElementClass, readonly Named[]>> = {
  object: [
    ['normal', 'Normal', { opacity: 1, x: 0, y: 0 }],
    ['skjult', 'Skjult', { opacity: 0, x: 0, y: 0 }],
    ['dempet', 'Dempet', { opacity: 0.8, x: 0, y: 0 }],
    ['fremhevet', 'Fremhevet', { opacity: 1, x: 0, y: -20 }],
    ['for-landing', 'Før landing', { opacity: 0, x: 0, y: -30 }],
    ['for-oppstigning', 'Før oppstigning', { opacity: 0, x: 0, y: 30 }],
  ],
  title: [['utenfor-venstre', 'Utenfor venstre', { opacity: 0, x: 'left', y: 0 }]],
  'card-title': [
    ['normal', 'Normal', { opacity: 1, panel: 'up' }],
    ['trukket-ned', 'Trukket ned', { panel: 'down' }],
    ['skjult', 'Skjult', { opacity: 0 }],
  ],
  panel: [
    ['normal', 'Normal', { opacity: 1 }],
    ['skjult', 'Skjult', { opacity: 0 }],
    ['dempet', 'Dempet', { opacity: 0.8 }],
  ],
  text: [
    ['normal', 'Normal', { opacity: 1, written: true }],
    ['skjult', 'Skjult', { opacity: 0 }],
    ['dempet', 'Dempet', { opacity: 0.8 }],
    ['uskrevet', 'Uskrevet', { written: false }],
    ['skrevet', 'Skrevet', { written: true }],
  ],
}

export const BUILT_IN_KEYFRAME_PRESETS: readonly KeyframePreset[] = Object.freeze(
  (Object.keys(BUILT_IN) as ElementClass[]).flatMap((elementClass) =>
    BUILT_IN[elementClass].map(([slug, name, values]) => ({ id: `${BUILT_IN_PRESET_ID_PREFIX}${elementClass}:${slug}`, name, elementClass, values })),
  ),
)

export function isBuiltInPreset(presetId: string): boolean {
  return BUILT_IN_KEYFRAME_PRESETS.some((preset) => preset.id === presetId)
}

/** Alle hurtiginnstillingene i en presentasjon, de innebygde først. */
export function keyframePresets(presentation: { keyframePresets?: readonly KeyframePreset[] }): readonly KeyframePreset[] {
  return [...BUILT_IN_KEYFRAME_PRESETS, ...(presentation.keyframePresets ?? [])]
}

/** Egenskapene innstillingen omfatter, i en fast rekkefølge. */
export function presetProperties({ values }: Pick<KeyframePreset, 'values'>): ElementProperty[] {
  return (Object.keys(values) as ElementProperty[]).filter((property) => values[property] !== undefined).sort()
}

/**
 * Om innstillingen passer nivået (`levelOf`): et av elementene på det har
 * samme klasse. `object` passer også slidetittelen.
 */
export function presetFitsLevel(preset: Pick<KeyframePreset, 'elementClass'>, level: readonly SlideElement[]): boolean {
  return level.some(
    ({ elementClass }) => elementClass === preset.elementClass || (elementClass === 'title' && preset.elementClass === 'object'),
  )
}

/**
 * Innstillingene som skal tilbys når disse nivåene er valgt. Er et nivå flere
 * elementer, utelates de innebygde som bare gjentar egenskaper det øverste har
 * fra før, ellers ville for eksempel «Skjult» stått to ganger.
 */
export function presetsFor(presets: readonly KeyframePreset[], levels: readonly (readonly SlideElement[])[]): KeyframePreset[] {
  if (levels.length === 0) return []
  return presets.filter((preset) =>
    levels.every((level) => {
      if (!presetFitsLevel(preset, level)) return false
      if (!isBuiltInPreset(preset.id) || presetFitsLevel(preset, level.slice(0, 1))) return true
      return presetProperties(preset).every((property) => propertyOwner(level, property) !== level[0])
    }),
  )
}

/** Verdiene innstillingen gir hvert element på nivået. Hver egenskap skrives på elementet som bærer den. */
export function presetValuesFor(preset: Pick<KeyframePreset, 'values'>, level: readonly SlideElement[]): Record<ElementId, ElementValues> {
  const result: Record<ElementId, ElementValues> = {}
  for (const property of presetProperties(preset)) {
    const owner = propertyOwner(level, property)
    if (owner) result[owner.id] = { ...result[owner.id], [property]: preset.values[property] }
  }
  return result
}

/** Verdien nivået har nå, med den ordinære justeringen skrevet ut. */
function levelValue(level: readonly SlideElement[], pose: SlidePose, property: ElementProperty): ElementValues[ElementProperty] {
  const owner = propertyOwner(level, property)
  const own = owner && pose.get(owner.id)
  if (!own) return undefined
  return own[property] ?? owner.ordinaryAlign ?? undefined
}

/** Om nivået allerede har alle verdiene innstillingen gir. */
export function presetIsApplied(preset: Pick<KeyframePreset, 'values'>, level: readonly SlideElement[], pose: SlidePose): boolean {
  return presetProperties(preset).every((property) => levelValue(level, pose, property) === preset.values[property])
}

/** Klassen en innstilling som omfatter `properties`, får på nivået, eller `null` når ingen klasse der har alle. */
export function presetClass(level: readonly SlideElement[], properties: readonly ElementProperty[]): ElementClass | null {
  return level.find(({ elementClass }) => hasProperties(elementClass, properties))?.elementClass ?? null
}

/** Om elementer av klassen har alle egenskapene. */
export function hasProperties(elementClass: ElementClass, properties: readonly ElementProperty[]): boolean {
  return properties.every((property) => ELEMENT_PROPERTIES[elementClass].includes(property))
}

/**
 * Det en ny innstilling skal lagre når den omfatter `properties` slik nivået er
 * nå, eller `null` når ingen klasse på nivået har alle egenskapene.
 */
export function presetFromLevel(
  level: readonly SlideElement[],
  pose: SlidePose,
  properties: readonly ElementProperty[],
): Pick<KeyframePreset, 'elementClass' | 'values'> | null {
  const elementClass = presetClass(level, properties)
  if (!elementClass || properties.length === 0) return null
  const values = Object.fromEntries(properties.map((property) => [property, levelValue(level, pose, property)]))
  return { elementClass, values }
}
