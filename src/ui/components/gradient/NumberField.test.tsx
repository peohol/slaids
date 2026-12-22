import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NumberField, type NumberFieldProps } from './NumberField'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function mount(props: Partial<NumberFieldProps>) {
  const onCommit = vi.fn()
  act(() => root.render(<NumberField label="X" value={null} onCommit={onCommit} {...props} />))
  const field = container.querySelector('input')!
  const press = (key: string, shiftKey = false) => act(() => void field.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true })))
  return { field, press, onCommit }
}

describe('tallfeltet uten ett tall å vise', () => {
  it('står tomt med en forklaring, og lagrer ingenting før noe er skrevet', () => {
    const { field, press, onCommit } = mount({ placeholder: 'ulik' })
    expect(field.value).toBe('')
    expect(field.placeholder).toBe('ulik')
    press('Enter')
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('gir piltastene videre som endringer, til noe er skrevet i feltet', () => {
    const onStep = vi.fn()
    const { field, press, onCommit } = mount({ onStep })
    press('ArrowUp')
    press('ArrowDown', true)
    expect(onStep.mock.calls).toEqual([[1], [-10]])
    expect(onCommit).not.toHaveBeenCalled()

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '40')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    press('ArrowUp')
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(41)
    expect(onStep).toHaveBeenCalledTimes(2)
  })
})
