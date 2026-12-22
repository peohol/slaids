/**
 * Skjemaet for en egen hurtiginnstilling (§ 24.2 K): hva den kan omfatte, og
 * kommandoen som lagrer den. Rene funksjoner; skjemaet eier utkastet.
 */

import { addKeyframePreset, updateKeyframePreset } from '../../../../domain/commands'
import { propertyOwner } from '../../../../domain/keyframes/levels'
import { hasProperties, presetClass, presetFromLevel, presetProperties } from '../../../../domain/keyframes/presets'
import type { ElementProperty, KeyframePreset, SlidePose } from '../../../../domain/keyframes/types'
import { err } from '../../../../domain/result'
import type { Command, Level } from '../keyframeEdits'

/** Det man krysser av for. Forskyvningen er ett valg, slik den er én gruppe i flaten. */
export interface PresetChoice {
  label: string
  properties: readonly ElementProperty[]
}

const CHOICES: readonly PresetChoice[] = [
  { label: 'Opasitet', properties: ['opacity'] },
  { label: 'Forskyvning', properties: ['x', 'y'] },
  { label: 'Tittelpanel', properties: ['panel'] },
  { label: 'Justering', properties: ['align'] },
  { label: 'Skrevet tekst', properties: ['written'] },
]

export interface PresetDraft {
  /** Innstillingen som endres, eller `null` for en ny. */
  preset: KeyframePreset | null
  name: string
  /** Hva den skal omfatte, eller `null` når bare navnet endres. */
  choices: readonly PresetChoice[] | null
}

export const propertiesOf = (choices: readonly PresetChoice[]): ElementProperty[] => choices.flatMap(({ properties }) => properties)

/** Valgene som gjelder det som er valgt. */
export function choicesFor(level: Level): PresetChoice[] {
  return CHOICES.filter(({ properties }) => properties.every((property) => propertyOwner(level, property) !== undefined))
}

/**
 * Om `choice` kan lagres sammen med `chosen`. En innstilling gjelder én
 * elementklasse, og ingen av dem har for eksempel både forskyvning og skrevet tekst.
 */
export function canCombine(level: Level, chosen: readonly PresetChoice[], choice: PresetChoice): boolean {
  return presetClass(level, propertiesOf([...chosen, choice])) !== null
}

/** Et nytt utkast omfatter så mye som mulig av det som er valgt. */
export function newDraft(level: Level): PresetDraft {
  const choices = choicesFor(level).reduce<PresetChoice[]>(
    (chosen, choice) => (canCombine(level, chosen, choice) ? [...chosen, choice] : chosen),
    [],
  )
  return { preset: null, name: '', choices }
}

/** Utkastet som gir innstillingen verdiene det valgte har nå. */
export function editDraft(preset: KeyframePreset): PresetDraft {
  const covered = presetProperties(preset)
  return { preset, name: preset.name, choices: CHOICES.filter(({ properties }) => properties.some((property) => covered.includes(property))) }
}

export const renameDraft = (preset: KeyframePreset): PresetDraft => ({ preset, name: preset.name, choices: null })

export const canSave = ({ name, choices }: PresetDraft): boolean => name.trim() !== '' && (choices === null || choices.length > 0)

/** Lagre utkastet, med verdiene nivået har i `pose`. */
export function savePresetCommand({ preset, name, choices }: PresetDraft, level: Level, pose: SlidePose): Command {
  return (presentation) => {
    if (preset && choices === null) return updateKeyframePreset(presentation, { presetId: preset.id, name })
    const properties = propertiesOf(choices ?? [])
    const saved = presetFromLevel(level, pose, properties)
    if (!saved) return err('INVALID_KEYFRAME_PRESET', 'Dette kan ikke lagres i én hurtiginnstilling.')
    if (!preset) return addKeyframePreset(presentation, { name, ...saved })
    // En innstilling for alle objekter skal fortsatt være det, også når den endres fra slidetittelen.
    const elementClass = hasProperties(preset.elementClass, properties) ? preset.elementClass : saved.elementClass
    return updateKeyframePreset(presentation, { presetId: preset.id, name, elementClass, values: saved.values })
  }
}
