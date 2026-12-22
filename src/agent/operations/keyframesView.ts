/**
 * Nøkkelbildene på en slide, slik en agent leser dem (IMPLEMENTATION_PLAN.md
 * § 24.2 M).
 *
 * Alt er lest av de rene funksjonene i `domain/keyframes/`, de samme som
 * editoren, avspilleren og rendreren bruker. Ingen regel står her. En slide med
 * presentasjonstrinn leses som nøkkelbildene trinnene tilsvarer.
 */

import { z } from 'zod'
import { describeKeyframe } from '../../domain/keyframes/describe'
import { canHaveKeyframes, slideElements, type ElementKind } from '../../domain/keyframes/elements'
import { ELEMENT_PROPERTIES, KEYFRAME_DEFAULT_EASING, KEYFRAME_DEFAULT_MS } from '../../domain/keyframes/model'
import { slideKeyframes } from '../../domain/keyframes/pose'
import type { ElementClass, ElementId, ElementState, Keyframe, KeyframeEasing, KeyframePreset } from '../../domain/keyframes/types'
import { drawnKeyframes } from '../../domain/keyframes/warnings'
import { err, ok, type Result } from '../../domain/result'
import type { Presentation, Slide, TextAlign } from '../../domain/types'

/* ------------------------------------------------------------------ *
 * Å peke på et nøkkelbilde
 * ------------------------------------------------------------------ */

/** Et nøkkelbilde, etter id eller nummer. */
export const keyframeRefSchema = z.union([z.string().min(1), z.number().int().min(1)])
export type KeyframeRef = z.output<typeof keyframeRefSchema>

/** Plassen til nøkkelbildet (0 er det første), eller nei med hvor mange som finnes. */
export function keyframeIndex(slide: Slide, ref: KeyframeRef): Result<number> {
  const keyframes = slideKeyframes(slide)
  const index = typeof ref === 'number' ? ref - 1 : keyframes.findIndex((keyframe) => keyframe.id === ref)
  if (keyframes[index]) return ok(index)
  const message = !canHaveKeyframes(slide)
    ? 'Bare vanlige slides og inndelinger kan ha nøkkelbilder.'
    : keyframes.length === 0
      ? 'Sliden har ingen nøkkelbilder.'
      : `Fant ikke nøkkelbildet. Oppgi id-en, eller nummeret fra 1 til ${keyframes.length}.`
  return err('KEYFRAME_NOT_FOUND', message, { slideId: slide.id, keyframe: ref, keyframeCount: keyframes.length })
}

/* ------------------------------------------------------------------ *
 * Lesing
 * ------------------------------------------------------------------ */

/** Overgangen inn til nøkkelbildet, med standardverdiene fylt ut. */
export interface KeyframeEntryView {
  start: 'click' | 'auto'
  /** Bare ved `auto`. */
  waitMs?: number
  durationMs: number
  easing: KeyframeEasing
}

/** Et nøkkelbilde. `keyframeId`, `entry` og `elements` har formen set_keyframes tar. */
export interface KeyframeView {
  keyframeId: string
  /** 1 er det første. */
  number: number
  /** Det første: avvikene fra den ordinære utformingen. De andre: endringene fra det forrige. */
  description: string
  /** Ubrukt på det første nøkkelbildet. */
  entry: KeyframeEntryView
  /** Bare avvikene fra den ordinære utformingen, aldri fra forrige nøkkelbilde. */
  elements: Record<ElementId, ElementState>
}

/** Noe et nøkkelbilde kan styre. `elementClass` sier hvilke egenskaper det har. */
export interface ElementView {
  elementId: ElementId
  name: string
  kind: ElementKind
  elementClass: ElementClass
  parentId: ElementId | null
  /** Et annet element som er samme visuelle objekt; egenskaper begge har, settes på det. */
  sameAs?: ElementId
  /** Den ordinære justeringen, der elementet har en. */
  align?: TextAlign
  /** Teksten er tom. */
  empty?: true
}

/** Et element slik det tegnes i ett nøkkelbilde, med alt over det regnet med. */
export interface DrawnElementView {
  elementId: ElementId
  name: string
  opacity: number
  /** Samlet forskyvning i slidens piksler. */
  x: number
  y: number
  /** Publikum ser det ikke: gjennomsiktig, utenfor sliden eller et tittelpanel som er nede. */
  hidden: boolean
  align?: TextAlign
  panel?: 'up' | 'down'
  written?: boolean
}

export interface SlideKeyframesView {
  /** I rekkefølge; tom når sliden ingen har. */
  keyframes: KeyframeView[]
  /** Alt nøkkelbildene på sliden kan styre, i lesefølge. */
  elements: ElementView[]
  /** Bare når et nøkkelbilde er bedt om: hvordan hvert element tegnes der. */
  keyframeState?: { keyframeId: string; number: number; elements: DrawnElementView[] }
}

function entryView({ entry }: Keyframe): KeyframeEntryView {
  return {
    ...(entry?.start === 'auto' ? { start: 'auto', waitMs: entry.waitMs ?? 0 } : { start: 'click' }),
    durationMs: entry?.durationMs ?? KEYFRAME_DEFAULT_MS,
    easing: entry?.easing ?? KEYFRAME_DEFAULT_EASING,
  }
}

export function keyframeViews(presentation: Presentation, slide: Slide): KeyframeView[] {
  return slideKeyframes(slide).map((keyframe, index) => ({
    keyframeId: keyframe.id,
    number: index + 1,
    description: describeKeyframe(slide, index, presentation.theme),
    entry: entryView(keyframe),
    elements: structuredClone(keyframe.elements ?? {}),
  }))
}

/** Nøkkelbildene og elementene. `at` (0 er det første) legger til tilstanden der. */
export function slideKeyframesView(presentation: Presentation, slide: Slide, at?: number): SlideKeyframesView {
  const keyframes = keyframeViews(presentation, slide)
  return {
    keyframes,
    elements: slideElements(slide, presentation.theme).map((element) => ({
      elementId: element.id,
      name: element.name,
      kind: element.kind,
      elementClass: element.elementClass,
      parentId: element.parentId,
      ...(element.sameAs === null ? {} : { sameAs: element.sameAs }),
      ...(element.ordinaryAlign === null ? {} : { align: element.ordinaryAlign }),
      ...(element.empty ? { empty: true } : {}),
    })),
    ...(at === undefined
      ? {}
      : { keyframeState: { keyframeId: keyframes[at].keyframeId, number: at + 1, elements: drawnElements(presentation, slide, at) } }),
  }
}

function drawnElements(presentation: Presentation, slide: Slide, at: number): DrawnElementView[] {
  const { pose, resolved } = drawnKeyframes(presentation, slide)[at]
  return slideElements(slide).map(({ id, name, elementClass, ordinaryAlign }) => {
    const own = pose.get(id)!
    const { opacity, x, y, hidden } = resolved.get(id)!
    const has = ELEMENT_PROPERTIES[elementClass]
    return {
      elementId: id,
      name,
      // Uten støyen et produkt av flyttall gir (0,7 × 0,1).
      opacity: Number(opacity.toPrecision(12)),
      x,
      y,
      hidden,
      ...(has.includes('align') ? { align: own.align ?? ordinaryAlign ?? 'left' } : {}),
      ...(has.includes('panel') ? { panel: own.panel } : {}),
      ...(has.includes('written') ? { written: own.written } : {}),
    }
  })
}

/** En av presentasjonens egne hurtiginnstillinger. */
export interface KeyframePresetView {
  presetId: string
  name: string
  elementClass: ElementClass
  values: KeyframePreset['values']
}

export function presetViews({ keyframePresets = [] }: Pick<Presentation, 'keyframePresets'>): KeyframePresetView[] {
  return keyframePresets.map(({ id, name, elementClass, values }) => ({ presetId: id, name, elementClass, values: { ...values } }))
}
