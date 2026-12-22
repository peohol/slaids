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

  it('lar piltastene begynne på et oppgitt tall', () => {
    const { press, onCommit } = mount({ stepFrom: -792 })
    press('ArrowUp')
    press('ArrowUp', true)
    expect(onCommit.mock.calls).toEqual([[-791], [-782]])
  })
})
