// @vitest-environment node
/**
 * Hvem som får arbeide i nettleseren: en PDF alene, previews side om side,
 * køen i rekkefølge og kort, og den som ikke får plass i tide, får et lesbart nei.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { RenderBusyError, renderGate } from './gate'

afterEach(() => {
  vi.useRealTimers()
})

/** Om løftet er innfridd etter at alt som venter i køen av mikrooppgaver, er kjørt. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false
  void promise.then(
    () => (done = true),
    () => (done = true),
  )
  await new Promise((resolve) => setTimeout(resolve, 0))
  return done
}

describe('plassen i nettleseren', () => {
  it('lar en PDF arbeide alene, og previews side om side opp til grensen', async () => {
    const gate = renderGate({ previews: 2, waiting: 10 })
    const first = await gate.enter('preview')
    const second = await gate.enter('preview')
    const third = gate.enter('preview')
    expect(await settled(third)).toBe(false)

    // En PDF venter til alle previews er ferdige, og slipper ingen inn så lenge den pågår.
    const pdf = gate.enter('pdf')
    first()
    expect(await settled(third)).toBe(true)
    second()
    ;(await third)()
    const leavePdf = await pdf
    const during = gate.enter('preview')
    expect(await settled(during)).toBe(false)
    leavePdf()
    ;(await during)()
    // Å gi tilbake to ganger frigjør ikke mer enn det som ble tatt.
    leavePdf()
    const again = await gate.enter('pdf', 0)
    await expect(gate.enter('preview', 0)).rejects.toBeInstanceOf(RenderBusyError)
    again()
  })

  it('lar ikke previews gå forbi en PDF som venter', async () => {
    const gate = renderGate({ previews: 2, waiting: 10 })
    const running = await gate.enter('preview')
    const order: string[] = []
    const pdf = gate.enter('pdf').then((leave) => (order.push('pdf'), leave))
    const later = gate.enter('preview').then((leave) => (order.push('preview'), leave))
    expect(await settled(later)).toBe(false)
    running()
    ;(await pdf)()
    ;(await later)()
    expect(order).toEqual(['pdf', 'preview'])
  })

  it('avviser straks når køen er full, og når ventetiden er null', async () => {
    const gate = renderGate({ previews: 1, waiting: 2 })
    const pdf = await gate.enter('pdf')
    const waiting = [gate.enter('preview'), gate.enter('preview')]
    await expect(gate.enter('preview')).rejects.toBeInstanceOf(RenderBusyError)
    pdf()
    for (const entry of waiting) (await entry)()
    const held = await gate.enter('preview')
    await expect(gate.enter('pdf', 0)).rejects.toBeInstanceOf(RenderBusyError)
    held()
  })

  it('gir opp etter ventetiden, og slipper da inn den som stod bak', async () => {
    vi.useFakeTimers()
    const gate = renderGate({ previews: 2, waiting: 10 })
    const held = await gate.enter('preview')
    const pdf = gate.enter('pdf', 1000)
    let previewIn = false
    void gate.enter('preview', 5000).then(() => (previewIn = true))
    const refused = expect(pdf).rejects.toBeInstanceOf(RenderBusyError)
    await vi.advanceTimersByTimeAsync(1000)
    await refused
    expect(previewIn).toBe(true)
    held()
  })
})
