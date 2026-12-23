/**
 * Bakgrunnseffekten på aksentformateringen i teksten (§ 14.4): overskrifter
 * tegnet som pille.
 *
 * Effekten er temaets (`accentEffect`): tittelpillenes, med
 * aksentformateringens egne valg lagt over. En gjennomsiktig pille tegnes med
 * to pseudo-elementer bak teksten – filteret (`::before`) og fyllet med sin
 * dekkevne (`::after`) – så markupen er den samme i editoren (Tiptap) og i den
 * statiske visningen, og verken markør, utvalg, linjebryting eller tilpasning
 * merker noen forskjell. Hvilken modus pillene tegnes i, står som
 * `data-accent-surface` på sliden; verdiene som variabler (`pillTokenStyle`).
 *
 * Pillen ser det som er tegnet under den: slidens bakgrunn, og i et kort
 * kortets ferdige flate. Det er det `AccentBackdrop` beskriver, så teksten i
 * pillen velges mot hele kjeden (`surfaceStackTextLook`) – også når kortets og
 * pillens lysstyrke ganges sammen.
 */

import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { Fill } from '../../domain/fill'
import type { SurfaceLayer } from '../../domain/surfaceContrast'
import { accentEffect, surfaceLayers, type SurfaceEffect } from '../../domain/surfaceEffect'
import type { PresentationTheme, RichDoc, RichNode } from '../../domain/types'
import { usePageColors, useSlideRender } from './SlideRenderContext'

/** Det en aksentpille tegnes over: slidens bakgrunn og flatene mellom den og pillen. */
export interface AccentBackdrop {
  background: Fill
  below: readonly SurfaceLayer[]
}

/** Aksentformateringens effekt og det den tegnes over. */
export interface AccentSurface {
  effect: SurfaceEffect
  backdrop: AccentBackdrop
}

const AccentBackdropContext = createContext<AccentBackdrop | null>(null)

/** Gir aksentpillene inne i `children` en flate å tegnes over, som et kort. */
export function AccentBackdropProvider({ value, children }: { value: AccentBackdrop; children: ReactNode }) {
  return <AccentBackdropContext.Provider value={value}>{children}</AccentBackdropContext.Provider>
}

/** Aksentformateringen der den tegnes: temaets effekt, over kortet rundt eller sliden. */
export function useAccentSurface(): AccentSurface {
  const { theme } = useSlideRender()
  const { background } = usePageColors()
  const provided = useContext(AccentBackdropContext)
  const { opacity, blur, brightness } = accentEffect(theme)
  return useMemo(
    () => ({ effect: { opacity, blur, brightness }, backdrop: provided ?? { background, below: [] } }),
    [opacity, blur, brightness, provided, background],
  )
}

/** Hvordan aksentpillene tegnes: som før, med fyll med dekkevne, eller også med filter. */
export type AccentSurfaceMode = 'fill' | 'filter'

/** Modusen for en effekt, eller `null` når pillen er heldekkende og tegnes nøyaktig som før. */
export function accentSurfaceMode(effect: SurfaceEffect): AccentSurfaceMode | null {
  const plan = surfaceLayers(effect)
  if (!plan) return null
  return plan.filtered ? 'filter' : 'fill'
}

/** Det en pille kan stå i og likevel tones for seg. En liste er ikke med (§ 24.2 H). */
const OPEN_NODES = new Set(['blockquote', 'table', 'tableRow', 'tableHeader', 'tableCell'])

/** Om noden er en aksentpille, eller et sitat eller en tabell med en i seg. */
export function hasPill({ type, content }: RichNode): boolean {
  return type === 'heading' || (OPEN_NODES.has(type) && content?.some(hasPill) === true)
}

/**
 * Om teksten har aksentpiller med filter. I et nøkkelbilde tones den da lag for
 * lag, sammen med kortflaten den står på (`PILL_DOC_CLASS`).
 */
export function hasFilterPills(theme: PresentationTheme, doc: RichDoc): boolean {
  return accentSurfaceMode(accentEffect(theme)) === 'filter' && doc.content?.some(hasPill) === true
}

/** Attributtet sliden setter for aksentpillenes modus; ingenting når de er heldekkende. */
export function accentSurfaceAttributes(effect: SurfaceEffect): { 'data-accent-surface'?: AccentSurfaceMode } {
  const mode = accentSurfaceMode(effect)
  return mode ? { 'data-accent-surface': mode } : {}
}
