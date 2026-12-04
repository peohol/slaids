/**
 * En glidebryter som endrer presentasjonen (§ 14.3): én bevegelse er ett
 * utkast og ett angresteg, og den er bundet til dokumentet og målet den
 * begynte på. Alt som gjør utkastet foreldet – Escape, angre og gjør om, en
 * endring utenfra, et nytt mål, at nettleseren avbryter pekeren – legger det
 * tilbake, og resten av den samme bevegelsen gjør ingenting.
 */

import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setTheme } from '../../../domain/commands'
import { HUMAN_EDIT } from '../../../domain/commands/manualLayout'
import { createPresentation } from '../../../domain/presentation'
import { withThemeSurfaceValue } from '../../../domain/surfaceEffect'
import type { Presentation } from '../../../domain/types'
import { useEditorStore, useShownPresentation } from '../../../state/store'
import { usePresentationSlider, type PresentationSlider } from './usePresentationSlider'

/** Temaets opasitet for en flate, i prosent, slik glidebryteren viser den. */
const opacityOf = (presentation: Presentation | null, surface: 'card' | 'cardTitle' = 'card') =>
  Math.round((presentation?.theme.cardEffects[surface].opacity ?? 1) * 100)

const store = useEditorStore.getState
const saved = () => opacityOf(store().presentation)
const steps = () => store().past.length

/** Det siste kontrollen ga: glidebryteren og verdien som vises. */
const probe: { slider: PresentationSlider<number> | null; shown: number | null } = { slider: null, shown: null }

function Harness({ surface }: { surface: 'card' | 'cardTitle' }) {
  const presentation = useShownPresentation()
  const value = opacityOf(presentation, surface)
  const slider = usePresentationSlider<number>(
    `theme-${surface}`,
    (current, next) =>
      setTheme(current, { cardEffects: withThemeSurfaceValue(current.theme.cardEffects, surface, 'opacity', next / 100) }, HUMAN_EDIT),
    { value, target: `theme/${surface}` },
  )
  useEffect(() => {
    probe.slider = slider
    probe.shown = value
  })
  return null
}

let container: HTMLDivElement | null = null
let root: Root | null = null

function mount(surface: 'card' | 'cardTitle' = 'card') {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container ??= document.body.appendChild(document.createElement('div'))
  root ??= createRoot(container)
  act(() => root!.render(<Harness surface={surface} />))
}

const step = (action: (slider: PresentationSlider<number>) => void) => act(() => action(probe.slider!))
const escape = () => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })))

beforeEach(() => {
  store().setPresentation(createPresentation({ title: 'Glidebryter' }))
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
  probe.slider = null
})

describe('usePresentationSlider', () => {
  it('viser utkastet under bevegelsen og lagrer ett angresteg når den slippes', () => {
    mount()
    step((s) => s.onStart())
    step((s) => s.onAdjust(70))
    step((s) => s.onAdjust(40))
    expect(probe.shown).toBe(40)
    expect(saved()).toBe(100)
    expect(steps()).toBe(0)
    step((s) => s.onRelease())
    expect(saved()).toBe(40)
    expect(steps()).toBe(1)
    expect(store().preview).toBeNull()
  })

  it('lagrer ingenting når bevegelsen ender der den begynte', () => {
    mount()
    step((s) => s.onStart())
    step((s) => s.onAdjust(60))
    step((s) => s.onAdjust(100))
    step((s) => s.onRelease())
    expect(steps()).toBe(0)
    // Et trykk uten bevegelse heller ikke.
    step((s) => s.onStart())
    step((s) => s.onRelease())
    expect(steps()).toBe(0)
  })

  it('Escape legger utkastet tilbake, og resten av bevegelsen gjør ingenting; den neste virker', () => {
    mount()
    step((s) => s.onStart())
    step((s) => s.onAdjust(50))
    escape()
    expect(probe.shown).toBe(100)
    step((s) => s.onAdjust(20))
    expect(probe.shown).toBe(100)
    step((s) => s.onRelease())
    expect(steps()).toBe(0)
    step((s) => s.onStart())
    step((s) => s.onAdjust(30))
    step((s) => s.onRelease())
    expect(saved()).toBe(30)
    expect(steps()).toBe(1)
  })

  it('avbrytes av angre og gjør om, også før steget er gjort', () => {
    mount()
    step((s) => s.onStart())
    step((s) => s.onAdjust(30))
    step((s) => s.onRelease())
    step((s) => s.onStart())
    step((s) => s.onAdjust(60))
    act(() => store().undo())
    step((s) => s.onAdjust(70))
    step((s) => s.onRelease())
    // Angre gjelder det forrige steget; den avbrutte bevegelsen la ingenting over det.
    expect(saved()).toBe(100)
    act(() => store().redo())
    expect(saved()).toBe(30)
  })

  it('avbrytes av en endring utenfra, og lagrer den aldri over', () => {
    mount()
    step((s) => s.onStart())
    step((s) => s.onAdjust(50))
    act(() => {
      store().run('annet', (current) => setTheme(current, { boxShadows: false }, HUMAN_EDIT))
    })
    step((s) => s.onAdjust(40))
    step((s) => s.onRelease())
    expect(saved()).toBe(100)
    expect(store().presentation?.theme.boxShadows).toBe(false)
    expect(steps()).toBe(1)
  })

  it('avbrytes når målet byttes, og lagrer aldri på det nye målet', () => {
    mount('card')
    step((s) => s.onStart())
    step((s) => s.onAdjust(50))
    mount('cardTitle')
    step((s) => s.onAdjust(40))
    step((s) => s.onRelease())
    expect(opacityOf(store().presentation, 'card')).toBe(100)
    expect(opacityOf(store().presentation, 'cardTitle')).toBe(100)
    expect(steps()).toBe(0)
  })

  it('en avbrutt peker (rulling, tapt grep) gjør resten av bevegelsen virkningsløs til den slippes', () => {
    mount()
    step((s) => s.onStart())
    step((s) => s.onAdjust(50))
    step((s) => s.onCancel())
    expect(probe.shown).toBe(100)
    // Mer fra den samme pekeren er ikke en ny, direkte endring.
    step((s) => s.onAdjust(40))
    expect(steps()).toBe(0)
    act(() => void window.dispatchEvent(new Event('pointerup')))
    // Etterpå er en endring uten bevegelse rundt seg (et hjelpemiddel) en vanlig endring.
    step((s) => s.onAdjust(40))
    expect(saved()).toBe(40)
    expect(steps()).toBe(1)
  })

  it('legger utkastet tilbake når kontrollen forsvinner midt i en bevegelse', () => {
    mount()
    step((s) => s.onStart())
    step((s) => s.onAdjust(50))
    expect(store().preview).not.toBeNull()
    act(() => root!.unmount())
    root = null
    expect(store().preview).toBeNull()
    expect(steps()).toBe(0)
  })
})
