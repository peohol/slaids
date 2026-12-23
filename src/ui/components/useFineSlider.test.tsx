/** Shift gjør glidebryteren tregere: verdien regnes av hvor langt pekeren flyttes. */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useFineSlider } from './useFineSlider'

let host: HTMLDivElement
let root: Root
let adjusted: number[]

function Slider() {
  const props = useFineSlider(
    { onStart: () => undefined, onAdjust: (value) => adjusted.push(value), onRelease: () => undefined, onCancel: () => undefined },
    { min: 0, max: 10_000, step: 100 },
  )
  return <input type="range" min={0} max={10_000} step={100} value={2000} {...props} />
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  adjusted = []
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  act(() => root.render(<Slider />))
  // 100 px bred: én piksel er 100 ms uten Shift.
  input().getBoundingClientRect = () => ({ width: 100 }) as DOMRect
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const input = () => host.querySelector('input')!
const pointer = (type: string, clientX: number, shiftKey = false) =>
  act(() => void input().dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, shiftKey })))
/** Nettleserens eget forslag: håndtaket til pekeren. */
const native = (value: number) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), String(value))
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })

describe('useFineSlider', () => {
  it('lar nettleseren styre et drag uten Shift', () => {
    pointer('pointerdown', 20)
    pointer('pointermove', 30)
    native(3000)
    expect(adjusted).toEqual([3000])
  })

  it('går en femtedel så fort med Shift, og full fart uten hopp når Shift slippes', () => {
    pointer('pointerdown', 20)
    pointer('pointermove', 25, true) // 5 px → 5 × 100 / 5 = 100
    native(2500)
    pointer('pointermove', 35, true) // 10 px → 200
    pointer('pointermove', 38) // 3 px → 300
    native(3800)
    expect(adjusted).toEqual([2100, 2300, 2600])
  })

  it('samler opp små bevegelser og holder seg innenfor grensene', () => {
    pointer('pointerdown', 20)
    for (let x = 21; x <= 25; x++) pointer('pointermove', x, true)
    expect(adjusted.at(-1)).toBe(2100)
    pointer('pointermove', -2000, true)
    expect(adjusted.at(-1)).toBe(0)
    // Tilbake fra enden svarer med en gang.
    pointer('pointermove', -1995, true)
    expect(adjusted.at(-1)).toBe(100)
  })

  it('virker som vanlig igjen etter at draget er sluppet', () => {
    pointer('pointerdown', 20)
    pointer('pointermove', 25, true)
    pointer('pointerup', 25)
    native(4000)
    expect(adjusted).toEqual([2100, 4000])
  })
})
