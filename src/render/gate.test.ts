// @vitest-environment node
/**
 * Felles minne for fanene: ingen slipper inn over grensen, køen går i
 * rekkefølge, og den som ikke får plass i tide, får et lesbart nei.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { SERVER_PDF_LIMITS } from '../export/deckPdf'
import { PREVIEW_TAB_MB, RENDER_MEMORY_MB, RenderBusyError, pdfTabMb, renderGate } from './gate'

afterEach(() => {
  vi.useRealTimers()
})

describe('felles minne for nettleserfanene', () => {
  it('gir den største tillatte PDF-en plass, med et preview ved siden av', () => {
    expect(pdfTabMb(SERVER_PDF_LIMITS.imagePixels) + PREVIEW_TAB_MB).toBeLessThanOrEqual(RENDER_MEMORY_MB)
    expect(pdfTabMb(0)).toBeGreaterThan(0)
  })

  it('slipper inn så mye som får plass, og resten når noe gis tilbake', async () => {
    const gate = renderGate(1000)
    const pdf = await gate.enter(900, 0)
    let admitted = false
    const preview = gate.enter(150, 10_000).then((leave) => {
      admitted = true
      return leave
    })
    await Promise.resolve()
    expect(admitted).toBe(false)
    pdf()
    const leave = await preview
    expect(admitted).toBe(true)
    // Å gi tilbake to ganger frigjør ikke mer enn det som ble tatt.
    pdf()
    await expect(gate.enter(900, 0)).rejects.toBeInstanceOf(RenderBusyError)
    leave()
    await expect(gate.enter(1000, 0)).resolves.toBeTypeOf('function')
  })

  it('lar ikke små forespørsler gå forbi en stor som venter', async () => {
    const gate = renderGate(1000)
    const first = await gate.enter(300, 0)
    const order: string[] = []
    const large = gate.enter(900, 10_000).then((leave) => (order.push('stor'), leave))
    const small = gate.enter(100, 10_000).then((leave) => (order.push('liten'), leave))
    await Promise.resolve()
    expect(order).toEqual([])
    first()
    ;(await large)()
    ;(await small)()
    expect(order).toEqual(['stor', 'liten'])
  })

  it('gir opp etter ventetiden, og slipper da inn den som stod bak', async () => {
    vi.useFakeTimers()
    const gate = renderGate(1000)
    const held = await gate.enter(500, 0)
    const large = gate.enter(800, 1000)
    const small = gate.enter(400, 5000)
    let smallIn = false
    void small.then(() => (smallIn = true))
    const refused = expect(large).rejects.toBeInstanceOf(RenderBusyError)
    await vi.advanceTimersByTimeAsync(1000)
    await refused
    expect(smallIn).toBe(true)
    held()
  })

  it('gir en fane større enn hele plassen alt, men bare alene', async () => {
    const gate = renderGate(1000)
    const huge = await gate.enter(5000, 0)
    await expect(gate.enter(1, 0)).rejects.toBeInstanceOf(RenderBusyError)
    huge()
    await expect(gate.enter(1, 0)).resolves.toBeTypeOf('function')
  })
})
