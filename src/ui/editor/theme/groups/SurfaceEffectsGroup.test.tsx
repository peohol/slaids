/**
 * Effektgruppen i temaflaten (§ 15.6 D): fellesverdier, kobling per gruppe og
 * egenskap, trinn og eldre verdier – slik en person bruker kontrollene.
 */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPresentation } from '../../../../domain/presentation'
import { themeGroupEffect, type ThemeSurfaceEffects } from '../../../../domain/surfaceEffect'
import type { Presentation } from '../../../../domain/types'
import { useEditorStore } from '../../../../state/store'
import { SurfaceEffectsGroup } from './SurfaceEffectsGroup'

const store = useEditorStore.getState
const effects = () => store().presentation!.theme.cardEffects
const steps = () => store().past.length

let container: HTMLDivElement | null = null
let root: Root | null = null

function Harness() {
  const presentation = useEditorStore((state) => state.presentation)
  return presentation ? <SurfaceEffectsGroup presentation={presentation} shown={presentation} /> : null
}

function mount() {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  act(() => root!.render(<Harness />))
}

const byTestId = (id: string) => {
  const element = container!.querySelector(`[data-testid="${id}"]`)
  if (!element) throw new Error(`Fant ikke ${id}`)
  return element as HTMLElement
}

const click = (id: string) => act(() => byTestId(id).click())

/** Skriv et tall i tallfeltet og trykk Enter, slik en person gjør. */
function type(id: string, value: string) {
  const input = byTestId(id) as HTMLInputElement
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
}

function withEffects(cardEffects: ThemeSurfaceEffects): Presentation {
  const deck = createPresentation({ title: 'Effekter' })
  return { ...deck, theme: { ...deck.theme, cardEffects } }
}

/** Et dekk lagret før trinnene: fellesverdiene utenfor dem, alt koblet. */
const legacy = () =>
  withEffects({ shared: { opacity: 1, blur: 12, brightness: 0.8 }, card: {}, cardTitle: {}, titlePill: {}, accent: {} })

beforeEach(() => store().setPresentation(legacy()))

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
})

describe('SurfaceEffectsGroup', () => {
  it('viser koblede verdier avslått med fellesverdien, og eldre verdier merket', () => {
    mount()
    const link = byTestId('theme-card-effect-blur-link')
    expect(link.getAttribute('aria-pressed')).toBe('true')
    expect((byTestId('theme-card-effect-blur-slider') as HTMLInputElement).disabled).toBe(true)
    expect((byTestId('theme-card-effect-blur-number') as HTMLInputElement).value).toBe('12')
    // Den eldre verdien vises som den er og merkes, både som fellesverdi og der den følges.
    expect(byTestId('theme-shared-effect-blur').textContent).toContain('Eldre verdi')
    expect(byTestId('theme-shared-effect-brightness').textContent).toContain('Eldre verdi')
    expect(byTestId('theme-shared-effect-opacity').textContent).not.toContain('Eldre verdi')
    // Fellesverdiene har ingen koblingsknapp.
    expect(container!.querySelector('[data-testid="theme-shared-effect-blur-link"]')).toBeNull()
  })

  it('frikobler på den eldre verdien uten å endre utseendet, og kobler igjen', () => {
    mount()
    click('theme-card-effect-blur-link')
    expect(effects().card).toEqual({ blur: 12 })
    expect(steps()).toBe(1)
    expect(byTestId('theme-card-effect-blur-link').getAttribute('aria-pressed')).toBe('false')
    expect((byTestId('theme-card-effect-blur-slider') as HTMLInputElement).disabled).toBe(false)
    expect(byTestId('theme-card-effect-blur').textContent).toContain('Eldre verdi')

    click('theme-card-effect-blur-link')
    expect(effects().card).toEqual({})
    expect(steps()).toBe(2)
  })

  it('lar en fellesjustering endre bare koblede verdier, i trinnene', () => {
    mount()
    click('theme-titlePill-effect-blur-link')
    // 9 ligger mellom trinnene og lagres som det nærmeste.
    type('theme-shared-effect-blur-number', '9')
    expect(effects().shared.blur).toBe(8)
    expect(themeGroupEffect(effects(), 'card').blur).toBe(8)
    expect(themeGroupEffect(effects(), 'accent').blur).toBe(8)
    // Den frikoblede står fast på verdien den hadde.
    expect(themeGroupEffect(effects(), 'titlePill').blur).toBe(12)
    expect(byTestId('theme-shared-effect-blur').textContent).not.toContain('Eldre verdi')
  })

  it('lagrer prosent som faktor i trinn på ti prosentpoeng', () => {
    mount()
    click('theme-accent-effect-opacity-link')
    type('theme-accent-effect-opacity-number', '34')
    expect(effects().accent).toEqual({ opacity: 0.3 })
    type('theme-shared-effect-brightness-number', '250')
    expect(effects().shared.brightness).toBe(2)
  })

  it('kobler en hel gruppe og nullstiller fellesverdiene som ett angresteg hver', () => {
    mount()
    click('theme-card-effect-opacity-link')
    click('theme-card-effect-blur-link')
    const before = steps()
    click('theme-group-effects-card-reset')
    expect(effects().card).toEqual({})
    click('theme-group-effects-shared-reset')
    expect(effects().shared).toEqual({ opacity: 1, blur: 0, brightness: 1 })
    expect(steps()).toBe(before + 2)
  })
})
