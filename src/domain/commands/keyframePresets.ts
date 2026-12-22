/**
 * Kommandoene for hurtiginnstillinger (IMPLEMENTATION_PLAN.md § 24.2 K).
 *
 * En innstilling kopierer verdiene når den brukes, så å endre eller slette den
 * påvirker aldri nøkkelbilder som finnes. De innebygde kan brukes, men ikke
 * endres.
 */

import { newKeyframePresetId } from '../ids'
import { slideElements } from '../keyframes/elements'
import { levelOf } from '../keyframes/levels'
import { ELEMENT_CLASSES, presetsRefusal } from '../keyframes/model'
import { isBuiltInPreset, keyframePresets, presetFitsLevel, presetProperties, presetValuesFor } from '../keyframes/presets'
import type { ElementId, ElementValues, KeyframePreset } from '../keyframes/types'
import { findSlide, touch } from '../presentation'
import { isRecord } from '../record'
import { err, ok, type Refusal, type Result } from '../result'
import type { Presentation } from '../types'
import { setElementValues, type KeyframeScope } from './keyframes'

const notFound = (presetId: string): Refusal => err('KEYFRAME_PRESET_NOT_FOUND', 'Fant ikke hurtiginnstillingen.', { presetId })

/** Avvisningen av felt med feil type: over REST og MCP er de JSON. */
function shapeRefusal({ name, elementClass, values }: Omit<KeyframePreset, 'id'>): Refusal | null {
  if (typeof name !== 'string') return err('INVALID_KEYFRAME_PRESET', 'Navnet må være tekst.')
  if (!ELEMENT_CLASSES.includes(elementClass)) {
    return err('INVALID_KEYFRAME_PRESET', `Elementklassen må være en av: ${ELEMENT_CLASSES.join(', ')}.`, { elementClass })
  }
  return isRecord(values) ? null : err('INVALID_KEYFRAME_PRESET', 'Verdiene må være et objekt.')
}

/** Innstillingen slik den lagres: navnet uten luft rundt, og bare egenskapene den omfatter. */
function storedPreset({ id, name, elementClass, values }: KeyframePreset): KeyframePreset {
  const covered = presetProperties({ values }).map((property) => [property, values[property]])
  return { id, name: name.trim(), elementClass, values: Object.fromEntries(covered) }
}

/** Skriv listen, eller fjern feltet når den er tom. */
function commitPresets(presentation: Presentation, presets: readonly KeyframePreset[]): Result<Presentation> {
  const refusal = presetsRefusal(presets)
  if (refusal) {
    const presetId = refusal.index === undefined ? undefined : presets[refusal.index].id
    return err('INVALID_KEYFRAME_PRESET', refusal.message, presetId === undefined ? undefined : { presetId })
  }
  const { keyframePresets: _old, ...rest } = presentation
  return ok(touch(presets.length > 0 ? { ...rest, keyframePresets: [...presets] } : rest))
}

/** Plassen til en av presentasjonens egne innstillinger. */
function indexOfOwn(presentation: Presentation, presetId: string): Result<number> {
  if (isBuiltInPreset(presetId)) {
    return err('INVALID_KEYFRAME_PRESET', 'De innebygde hurtiginnstillingene kan ikke endres eller slettes.', { presetId })
  }
  const index = (presentation.keyframePresets ?? []).findIndex((preset) => preset.id === presetId)
  return index < 0 ? notFound(presetId) : ok(index)
}

/** En ny innstilling sist i listen. */
export function addKeyframePreset(
  presentation: Presentation,
  input: Omit<KeyframePreset, 'id'> & { id?: string },
): Result<Presentation> {
  const refusal = shapeRefusal(input)
  if (refusal) return refusal
  const preset = storedPreset({ ...input, id: input.id ?? newKeyframePresetId() })
  return commitPresets(presentation, [...(presentation.keyframePresets ?? []), preset])
}

/** Nytt navn eller nye verdier. Utelatte felt er urørt; `values` erstatter alt innstillingen omfatter. */
export function updateKeyframePreset(
  presentation: Presentation,
  input: { presetId: string } & Partial<Omit<KeyframePreset, 'id'>>,
): Result<Presentation> {
  const at = indexOfOwn(presentation, input.presetId)
  if (!at.ok) return at
  const presets = [...presentation.keyframePresets!]
  const current = presets[at.value]
  const { name = current.name, elementClass = current.elementClass, values = current.values } = input
  const refusal = shapeRefusal({ name, elementClass, values })
  if (refusal) return refusal
  const next = storedPreset({ id: current.id, name, elementClass, values })
  if (JSON.stringify(next) === JSON.stringify(storedPreset(current))) return ok(presentation)
  presets[at.value] = next
  return commitPresets(presentation, presets)
}

export function deleteKeyframePreset(presentation: Presentation, input: { presetId: string }): Result<Presentation> {
  const at = indexOfOwn(presentation, input.presetId)
  if (!at.ok) return at
  return commitPresets(presentation, presentation.keyframePresets!.filter((_, index) => index !== at.value))
}

/** Verdiene i innstillingen satt på elementene. Egenskaper den ikke omfatter, er urørt. */
export function applyKeyframePreset(
  presentation: Presentation,
  input: { slideId: string; keyframeId: string; elementIds: readonly ElementId[]; presetId: string; scope?: KeyframeScope },
): Result<Presentation> {
  const { slideId, keyframeId, presetId, scope } = input
  const preset = keyframePresets(presentation).find((candidate) => candidate.id === presetId)
  if (!preset) return notFound(presetId)
  const slide = findSlide(presentation, slideId)
  if (!slide) return err('SLIDE_NOT_FOUND', 'Fant ikke sliden.', { slideId })
  const elements = slideElements(slide, presentation.theme)
  const values: Record<ElementId, ElementValues> = {}
  for (const elementId of input.elementIds) {
    const level = levelOf(elements, elementId)
    if (level.length === 0) return err('INVALID_KEYFRAMES', 'Elementet finnes ikke på sliden.', { slideId, elementId })
    if (!presetFitsLevel(preset, level)) {
      return err('INVALID_KEYFRAME_PRESET', `«${preset.name}» passer ikke dette elementet.`, { slideId, elementId, presetId })
    }
    Object.assign(values, presetValuesFor(preset, level))
  }
  return setElementValues(presentation, { slideId, keyframeId, elements: values, scope })
}
