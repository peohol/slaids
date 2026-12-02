import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isOklchInGamut, oklchToHex, type Oklch } from '../../../../src/domain/mesh'
import { ColorEditor } from './ColorEditor'

let host: HTMLDivElement | null = null
let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  host = null
  root = null
})

function renderEditor(color: Oklch, onChange: (c: Oklch) => void) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<ColorEditor color={color} gamut="srgb" onChange={onChange} />))
  return host.querySelector<HTMLInputElement>('.hex-input')!
}

function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('heksadesimalt fargefelt', () => {
  // Utenfor sRGB, og med mer presisjon enn 8 bit: en rundtur via hex ville endret den.
  const vivid: Oklch = { l: 0.85, c: 0.3, h: 145 }

  it('endrer ikke fargen når feltet bare får og mister fokus', () => {
    expect(isOklchInGamut(vivid)).toBe(false)
    const onChange = vi.fn()
    const input = renderEditor(vivid, onChange)
    act(() => {
      input.focus()
      input.blur()
    })
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('bruker en ny verdi som skrives inn', () => {
    const onChange = vi.fn()
    const input = renderEditor(vivid, onChange)
    act(() => {
      input.focus()
      type(input, '#3366CC')
    })
    act(() => input.blur())
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(oklchToHex(onChange.mock.calls[0][0])).toBe('#3366cc')
  })
})
