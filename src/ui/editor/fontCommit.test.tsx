/**
 * Et skriftvalg som venter på at skriften lastes, tas bare i bruk på dekket og
 * skriftene det ble tatt mot. Et nyere valg (også fra en annen velger, etter et
 * fanebytte), lukking av temaflaten, et annet dekk og en annen endring av
 * skriftene imens forkaster det; et fanebytte alene gjør det ikke.
 */

import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setTheme } from '../../domain/commands'
import { HUMAN_EDIT } from '../../domain/commands/manualLayout'
import { FONT_OPTIONS } from '../../domain/fonts'
import { createPresentation } from '../../domain/presentation'
import { useEditorStore } from '../../state/store'
import type * as Fonts from '../fonts'
import { useThemeWorkspace } from './theme/themeWorkspaceStore'

const pending = new Map<string, () => void>()

vi.mock('../fonts', async (original) => ({
  ...(await original<typeof Fonts>()),
  // Hver skrift laster til testen sier den er ferdig.
  ensureWebFonts: (stacks: string[]) =>
    new Promise((resolve) => pending.set(stacks[0], () => resolve({ failed: [] }))),
}))

const { useFontCommit } = await import('./FontPicker')

type Commit = ReturnType<typeof useFontCommit>['commit']

const [slow, fast] = FONT_OPTIONS.filter((font) => font.webFont)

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

/** Ta et valg som venter på skriften, og gi tilbake det som gjør den ferdig. */
function choose(picker: { commit: Commit }, font: (typeof FONT_OPTIONS)[number], apply: (stack: string) => void) {
  let done!: Promise<boolean>
  act(() => {
    done = picker.commit(font, '', apply)
  })
  return async (): Promise<boolean> => {
    let result = false
    await act(async () => {
      pending.get(font.stack)!()
      result = await done
    })
    return result
  }
}

let applied: string[] = []
const apply = (stack: string) => void applied.push(stack)

beforeEach(() => {
  pending.clear()
  applied = []
  // Et dekk der brødteksten har sin egen skrift, så «Følger felles» er en endring.
  const deck = createPresentation({ title: 'Dekk A' })
  useEditorStore.getState().setPresentation({ ...deck, theme: { ...deck.theme, fonts: { ...deck.theme.fonts, body: fast.stack } } })
})

describe('useFontCommit', () => {
  it('tar bare det siste valget i bruk, også på tvers av velgere', async () => {
    const first = mountPicker()
    const slowDone = choose(first, slow, apply)
    first.unmount()

    const second = mountPicker()
    expect(await choose(second, fast, apply)()).toBe(true)
    expect(await slowDone()).toBe(false)
    expect(applied).toEqual([fast.stack])
    second.unmount()
  })

  it('tar et valg i bruk etter et fanebytte når ingenting annet har skjedd', async () => {
    const first = mountPicker()
    const done = choose(first, slow, apply)
    first.unmount()
    expect(await done()).toBe(true)
    expect(applied).toEqual([slow.stack])
  })

  it('forkaster et valg når et annet dekk åpnes imens', async () => {
    const picker = mountPicker()
    const done = choose(picker, slow, apply)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'Dekk B' }))
    expect(await done()).toBe(false)
    expect(applied).toEqual([])
    picker.unmount()
  })

  it('forkaster et valg når skriftene endres på annen måte imens', async () => {
    const picker = mountPicker()
    const done = choose(picker, slow, apply)
    // «Følger felles» (eller en tilbakestilling) mens skriften laster.
    const changed = useEditorStore.getState().run('reset', (current) =>
      setTheme(current, { fonts: { base: current.theme.fonts.base } }, HUMAN_EDIT),
    )
    expect(changed).toBe(true)
    expect(await done()).toBe(false)
    expect(applied).toEqual([])
    picker.unmount()
  })

  it('forkaster et valg når temaflaten lukkes imens', async () => {
    const deck = useEditorStore.getState().presentation!
    useThemeWorkspace.getState().openFor(deck)
    const picker = mountPicker()
    const done = choose(picker, slow, apply)
    useThemeWorkspace.getState().close()
    expect(await done()).toBe(false)
    expect(applied).toEqual([])
    picker.unmount()
  })
})
