/** Gruppen «Sliden starter» (§ 24.3) slik en person bruker den. */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPresentation, createSlide } from '../../domain/presentation'
import type { Presentation } from '../../domain/types'
import { useEditorStore } from '../../state/store'
import { SlideStartGroup } from './SlideStartGroup'

const store = useEditorStore.getState
const deck = () => store().presentation!

let container: HTMLDivElement
let root: Root

function mount(index: number): void {
  act(() => root.render(<SlideStartGroup slideId={deck().slides[index].id} />))
}

const find = (testId: string) => container.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const text = (testId: string) => find(testId)?.textContent ?? null

function choose(testId: string, value: string): void {
  act(() => find(testId)!.querySelector<HTMLElement>(`[data-value="${value}"]`)!.click())
}

function type(testId: string, value: string): void {
  const input = find(testId) as HTMLInputElement
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const base = createPresentation({ title: 'Start' })
  const slides: Presentation['slides'] = [base.slides[0], createSlide(), { ...createSlide(), keyframes: [{ id: 'a' }, { id: 'b' }] }]
  store().setPresentation({ ...base, slides })
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('SlideStartGroup', () => {
  it('setter ett valg for hele presentasjonen, og lar én slide avvike', () => {
    mount(1)
    expect(text('slide-start-summary')).toBe('Starter ved klikk.')
    const before = store().past.length

    choose('deck-slide-start', 'auto')
    expect(deck().slideStart).toEqual({ kind: 'auto' })
    expect(text('slide-start-summary')).toBe('Starter automatisk etter 3 s.')

    choose('slide-start', 'auto')
    type('slide-start-wait', '0,5')
    expect(deck().slides[1].start).toEqual({ kind: 'auto', waitMs: 500 })
    expect(text('slide-start-summary')).toBe('Starter automatisk etter 0,5 s.')

    // Å velge det som alt er valgt, endrer verken ventetiden eller angreloggen.
    choose('slide-start', 'auto')
    choose('deck-slide-start', 'auto')
    expect(deck().slides[1].start).toEqual({ kind: 'auto', waitMs: 500 })

    choose('slide-start', 'inherit')
    expect('start' in deck().slides[1]).toBe(false)
    expect(text('slide-start-summary')).toBe('Starter automatisk etter 3 s.')
    expect(store().past.length - before).toBe(4)
  })

  it('sier hvilke slides som fortsatt venter på klikk, bare når presentasjonen går av seg selv', () => {
    mount(1)
    expect(text('slide-start-waiting')).toBeNull()
    choose('deck-slide-start', 'auto')
    expect(text('slide-start-waiting')).toBe('Nøkkelbilder på slide 3 venter fortsatt på klikk.')
  })

  it('tilbyr ikke forsiden noe eget valg: ingen slide kommer før den', () => {
    mount(0)
    expect(find('slide-start')).toBeNull()
    expect(find('deck-slide-start')).not.toBeNull()
  })
})
