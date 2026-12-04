/**
 * Et skriftvalg som fortsatt laster, får ikke overskrive et nyere valg – heller
 * ikke når velgeren som tok det, er borte fordi personen byttet temafane.
 */

import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { FONT_OPTIONS } from '../../domain/fonts'
import type * as Fonts from '../fonts'

const pending = new Map<string, () => void>()

vi.mock('../fonts', async (original) => ({
  ...(await original<typeof Fonts>()),
  // Hver skrift laster til testen sier den er ferdig.
  ensureWebFonts: (stacks: string[]) =>
    new Promise((resolve) => pending.set(stacks[0], () => resolve({ failed: [] }))),
}))

const { useFontCommit } = await import('./FontPicker')

type Commit = ReturnType<typeof useFontCommit>['commit']

/** En velger: gir sitt `commit` videre og forsvinner når den avmonteres. */
function mountPicker(): { commit: Commit; unmount: () => void } {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const handle = { commit: null as Commit | null }
  function Picker() {
    const { commit } = useFontCommit()
    useEffect(() => {
      handle.commit = commit
    })
    return null
  }
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  act(() => root.render(<Picker />))
  return { commit: (...args) => handle.commit!(...args), unmount: () => act(() => root.unmount()) }
}

describe('useFontCommit', () => {
  it('tar bare det siste valget i bruk, også på tvers av velgere', async () => {
    const [slow, fast] = FONT_OPTIONS.filter((font) => font.webFont)
    const applied: string[] = []
    const apply = (stack: string) => void applied.push(stack)

    // Første velger: et valg som laster, så forsvinner velgeren (fanen byttes).
    const first = mountPicker()
    let slowDone!: Promise<boolean>
    act(() => {
      slowDone = first.commit(slow, '', apply)
    })
    first.unmount()

    // En ny velger tar et nyere valg, som blir ferdig først.
    const second = mountPicker()
    let fastDone!: Promise<boolean>
    act(() => {
      fastDone = second.commit(fast, '', apply)
    })
    await act(async () => {
      pending.get(fast.stack)!()
      expect(await fastDone).toBe(true)
    })
    await act(async () => {
      pending.get(slow.stack)!()
      expect(await slowDone).toBe(false)
    })

    expect(applied).toEqual([fast.stack])
    second.unmount()
  })
})
