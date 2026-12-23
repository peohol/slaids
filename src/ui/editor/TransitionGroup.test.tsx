/**
 * Gruppen «Overgang» (§ 24.1 I) slik en person bruker den: velge en type på
 * hvert nivå, se hvilket nivå som gjelder, endre varigheten og gå tilbake til
 * arven – hver endring som ett angresteg.
 */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setSlideTransition } from '../../domain/commands'
import { createPresentation, createSection, createSlide } from '../../domain/presentation'
import { docToPlainText } from '../../domain/richdoc'
import type { Presentation, Slide } from '../../domain/types'
import { useEditorStore } from '../../state/store'
import { TransitionGroup } from './TransitionGroup'

const store = useEditorStore.getState
const deck = () => store().presentation!
const steps = () => store().past.length

let container: HTMLDivElement | null = null
let root: Root | null = null

/** Forside, en slide i første del, en inndeling «Metode» og en slide i den. */
function fourSlides(): Presentation {
  const base = createPresentation({ title: 'Overganger' })
  const [front] = base.slides
  return { ...base, slides: [front, createSlide(), createSection({ title: 'Metode' }), createSlide()] }
}

const slideAt = (index: number): Slide => deck().slides[index]

function mount(slideId: string) {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  act(() => root!.render(<TransitionGroup slideId={slideId} />))
}

function inScope(testId: string, scope: 'slide' | 'section' | 'deck'): HTMLElement {
  const element = container!.querySelector(`[data-testid="${testId}"][data-scope="${scope}"]`)
  if (!element) throw new Error(`Fant ikke ${testId} (${scope})`)
  return element as HTMLElement
}

function choose(scope: 'slide' | 'section' | 'deck', value: string) {
  const select = inScope('transition-kind', scope) as HTMLSelectElement
  act(() => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

const governing = () =>
  [...container!.querySelectorAll<HTMLElement>('[data-testid="transition-row"][data-governs]')].map(
    (row) => row.dataset.scope,
  )

beforeEach(() => store().setPresentation(fourSlides()))

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
})

describe('TransitionGroup', () => {
  it('viser ingen overgang og at presentasjonens nivå gjelder i et dekk uten innstillinger', () => {
    mount(slideAt(3).id)
    expect(container!.querySelector('[data-testid="transition-summary"]')!.textContent).toContain('ingen overgang')
    expect(governing()).toEqual(['deck'])
    expect((inScope('transition-kind', 'slide') as HTMLSelectElement).value).toBe('inherit')
    expect((inScope('transition-kind', 'deck') as HTMLSelectElement).value).toBe('none')
    for (const scope of ['slide', 'section', 'deck'] as const) {
      expect((inScope('transition-inherit', scope) as HTMLButtonElement).disabled).toBe(true)
    }
  })

  it('lar nærmeste nivå gjelde, sier hvor arven kommer fra, og går tilbake til arven', () => {
    mount(slideAt(3).id)
    const before = steps()

    choose('deck', 'crossfade')
    expect(deck().transition).toEqual({ kind: 'crossfade' })
    expect(inScope('transition-source', 'slide').textContent).toBe('Arver krysstoning, 0,25 s fra presentasjonen.')

    choose('section', 'fade-through')
    const section = slideAt(2)
    expect(section.kind === 'section' && section.sectionTransition).toEqual({ kind: 'fade-through' })
    expect(governing()).toEqual(['section'])
    expect(inScope('transition-source', 'slide').textContent).toBe(
      'Arver ton via svart, 0,4 s fra inndelingen «Metode».',
    )

    choose('slide', 'none')
    expect(slideAt(3).transition).toEqual({ kind: 'none' })
    expect(governing()).toEqual(['slide'])
    expect(container!.querySelector('[data-testid="transition-summary"]')!.textContent).toContain('ingen overgang')

    act(() => inScope('transition-inherit', 'slide').click())
    expect(slideAt(3).transition).toBeUndefined()
    expect(governing()).toEqual(['section'])
    // Fire endringer, fire angresteg.
    expect(steps() - before).toBe(4)
  })

  it('viser varigheten bare for en egen animert overgang, og lagrer den', () => {
    mount(slideAt(1).id)
    expect(container!.querySelector('[data-testid="transition-duration"]')).toBeNull()
    choose('slide', 'crossfade')
    const number = inScope('transition-duration', 'slide').querySelector('input[type="text"], input[inputmode]')
    expect(number).not.toBeNull()
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(number, '0,6')
      number!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => void number!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(slideAt(1).transition).toEqual({ kind: 'crossfade', durationMs: 600 })
  })

  it('viser utkastet mens varighetsbryteren dras, uten å lagre det', () => {
    mount(slideAt(1).id)
    choose('slide', 'crossfade')
    const id = slideAt(1).id
    act(() => store().showPreview((current) => setSlideTransition(current, id, { kind: 'crossfade', durationMs: 800 })))
    expect(container!.querySelector('[data-testid="transition-summary"]')!.textContent).toContain('0,8 s')
    expect(slideAt(1).transition).toEqual({ kind: 'crossfade' })
    act(() => store().showPreview(null))
    expect(container!.querySelector('[data-testid="transition-summary"]')!.textContent).toContain('0,25 s')
  })

  it('kaller forsidens del «Første del», og lar ikke forsidens egen overgang endres fordi den aldri spilles', () => {
    mount(slideAt(0).id)
    expect(container!.textContent).toContain('Første del (forsiden)')
    expect(container!.querySelector('[data-testid="transition-summary"]')!.textContent).toContain('vises først')
    expect(inScope('transition-source', 'slide').textContent).toContain('spilles aldri')
    expect((inScope('transition-kind', 'slide') as HTMLSelectElement).disabled).toBe(true)
    expect((inScope('transition-inherit', 'slide') as HTMLButtonElement).disabled).toBe(true)
    // Delens og presentasjonens rader gjelder slidene etter forsiden og kan endres.
    expect((inScope('transition-kind', 'section') as HTMLSelectElement).disabled).toBe(false)
    expect(governing()).toEqual([])
    expect(docToPlainText((slideAt(0) as Extract<Slide, { kind: 'section' }>).title)).toBe('Overganger')
  })

  it('gir knappene navn med raden, og knytter «Gjelder» og kilden til kontrollene', () => {
    mount(slideAt(3).id)
    choose('section', 'crossfade')
    const names = (['slide', 'section', 'deck'] as const).map((scope) =>
      inScope('transition-inherit', scope).getAttribute('aria-label'),
    )
    expect(names).toEqual([
      'Denne sliden: arv overgangen',
      'Inndelingen «Metode»: arv overgangen',
      'Presentasjonen: ingen overgang',
    ])
    expect(new Set(names).size).toBe(3)
    const described = (scope: 'slide' | 'section') =>
      inScope('transition-kind', scope)
        .getAttribute('aria-describedby')!
        .split(' ')
        .map((id) => document.getElementById(id)!.textContent)
    expect(described('section')).toEqual([inScope('transition-source', 'section').textContent, 'Gjelder'])
    expect(described('slide')).toEqual([inScope('transition-source', 'slide').textContent])
  })

  it('godtar en lovlig varighet mellom bryterens trinn og lagrer et skrevet tall som det er', () => {
    const id = slideAt(1).id
    act(
      () =>
        void store().run('agent', (current) => setSlideTransition(current, id, { kind: 'crossfade', durationMs: 350 })),
    )
    mount(id)
    const duration = inScope('transition-duration', 'slide')
    const number = duration.querySelector('input:not([type="range"])') as HTMLInputElement
    expect(number.value).toBe('0,35')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(number, '0,355')
      number.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => void number.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(slideAt(1).transition).toEqual({ kind: 'crossfade', durationMs: 355 })
  })

  it('stiller varigheten i sekunder, fra 0,1 til 10 i steg på 0,1, og holder et skrevet tall innenfor', () => {
    mount(slideAt(1).id)
    choose('slide', 'crossfade')
    const [slider, number] = inScope('transition-duration', 'slide').querySelectorAll('input')
    // Bryteren regner i millisekunder og sier sekunder.
    expect([slider.min, slider.max, slider.step]).toEqual(['100', '10000', '100'])
    expect(slider.getAttribute('aria-valuetext')).toBe('0,25 s')
    const write = (text: string) => {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(number, text)
        number.dispatchEvent(new Event('input', { bubbles: true }))
      })
      act(() => void number.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
      return slideAt(1).transition?.durationMs
    }
    expect(write('10')).toBe(10_000)
    expect(write('12')).toBe(10_000)
    expect(write('0')).toBe(100)
  })

  it('lagrer aldri et drag på en annen slide enn den det begynte på', () => {
    const [first, second] = [slideAt(1).id, slideAt(3).id]
    for (const id of [first, second]) {
      act(() => void store().run('oppsett', (current) => setSlideTransition(current, id, { kind: 'crossfade' })))
    }
    mount(first)
    const slider = () =>
      inScope('transition-duration', 'slide').querySelector('input[type="range"]') as HTMLInputElement
    act(() => void slider().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider(), '1000')
      slider().dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => root!.render(<TransitionGroup slideId={second} />))
    act(() => void slider().dispatchEvent(new PointerEvent('pointerup', { bubbles: true })))
    expect(deck().slides.find((each) => each.id === first)!.transition).toEqual({ kind: 'crossfade' })
    expect(deck().slides.find((each) => each.id === second)!.transition).toEqual({ kind: 'crossfade' })
  })

  it('tegner ingenting for en side som ikke er en forfattet slide', () => {
    mount('__share_qr__')
    expect(container!.innerHTML).toBe('')
  })
})
