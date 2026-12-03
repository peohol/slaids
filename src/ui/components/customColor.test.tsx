import { afterEach, describe, expect, it, vi } from 'vitest'
import { openSystemColorPicker } from './customColor'

const proto = HTMLInputElement.prototype as HTMLInputElement & { showPicker?: () => void }
const nativeShowPicker = proto.showPicker

afterEach(() => {
  vi.restoreAllMocks()
  proto.showPicker = nativeShowPicker
})

/** Stegene feltet tar mens velgeren åpnes, i rekkefølge, med hvor feltet stod ved hvert steg. */
function watchField(): string[] {
  const steps: string[] = []
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this instanceof HTMLInputElement) steps.push(`measure ${this.style.left},${this.style.top}`)
    return new DOMRect()
  })
  proto.showPicker = function (this: HTMLInputElement) {
    steps.push(`open ${this.style.left},${this.style.top}`)
  }
  return steps
}

describe('openSystemColorPicker', () => {
  // Chromium plasserer velgeren etter feltets sist beregnede boks, så feltet
  // må beregnes over fargeruten før velgeren åpnes. Ellers åpnes den første
  // velgeren i hjørnet, og senere velgere over fargeruten som ble brukt sist.
  it('beregner feltet over hver fargerute før velgeren åpnes', () => {
    const steps = watchField()
    openSystemColorPicker(new DOMRect(600, 400, 30, 30), '#123456', () => {})
    openSystemColorPicker(new DOMRect(80, 90, 24, 24), null, () => {})
    expect(steps).toEqual(['measure 600px,400px', 'open 600px,400px', 'measure 80px,90px', 'open 80px,90px'])
  })

  it('gir den valgte fargen til den som åpnet velgeren sist', () => {
    watchField()
    const first = vi.fn()
    const second = vi.fn()
    openSystemColorPicker(new DOMRect(0, 0, 10, 10), null, first)
    openSystemColorPicker(new DOMRect(0, 0, 10, 10), null, second)
    const field = document.querySelector<HTMLInputElement>('input.system-color-field')!
    field.value = '#abcdef'
    field.dispatchEvent(new Event('change'))
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledWith('#abcdef')
  })
})
