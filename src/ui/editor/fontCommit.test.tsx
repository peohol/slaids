/**
 * Et skriftvalg som venter på at skriften lastes, tas bare i bruk på dekket og
 * skriftene det ble tatt mot. Et nyere valg (også fra en annen velger, etter et
 * fanebytte), lukking av editoren, et annet dekk og en annen endring av
 * skriftene imens forkaster det; et fanebytte alene gjør det ikke.
 */

import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setTheme } from '../../domain/commands'
import { HUMAN_EDIT } from '../../domain/commands/manualLayout'
import { FONT_OPTIONS } from '../../domain/fonts'
import { createPresentation } from '../../domain/presentation'
import { titleDoc } from '../../domain/richdoc'
import { useEditorStore } from '../../state/store'
import type * as Fonts from '../fonts'
import { useThemeWorkspace } from './theme/themeWorkspaceStore'

/** Lastingen som venter for hver skrift; `fail` sier at en fil ikke kunne lastes. */
const pending = new Map<string, (fail?: boolean) => void>()
/** Tegnene som er lastet for hver skrift, og hvilke tekster det ble bedt om. */
const loaded = new Map<string, Set<string>>()
const requested: string[] = []

vi.mock('../fonts', async (original) => ({
  ...(await original<typeof Fonts>()),
  // Hver skrift laster til testen sier den er ferdig.
  ensureWebFonts: (stacks: string[], text = '') =>
    new Promise((resolve) => {
      requested.push(text)
      pending.set(stacks[0], (fail = false) => {
        if (!fail) loaded.set(stacks[0], new Set([...(loaded.get(stacks[0]) ?? []), ...text]))
        resolve({ ready: [], failed: fail ? [stacks[0]] : [] })
      })
    }),
  webFontsReady: (stacks: string[], text = '') => [...text].every((char) => loaded.get(stacks[0])?.has(char)),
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
  loaded.clear()
  requested.length = 0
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

  it('forkaster et valg når editoren lukkes imens', async () => {
    const deck = useEditorStore.getState().presentation!
    useThemeWorkspace.getState().attach(deck, true)
    const picker = mountPicker()
    const done = choose(picker, slow, apply)
    useThemeWorkspace.getState().detach()
    expect(await done()).toBe(false)
    expect(applied).toEqual([])
    picker.unmount()
  })
  it('laster også tegn som skrives mens skriften laster, før valget tas i bruk', async () => {
    const picker = mountPicker()
    let done!: Promise<boolean>
    act(() => {
      done = picker.commit(slow, '', apply)
    })
    // Et nytt skriftsystem i en tittel mens skriften laster.
    const deck = useEditorStore.getState().presentation!
    const [front, ...rest] = deck.slides
    useEditorStore.setState({ presentation: { ...deck, slides: [{ ...front, title: titleDoc('Привет') }, ...rest] } as typeof deck })
    await act(async () => {
      pending.get(slow.stack)!()
    })
    // Første lasting var for den gamle teksten: valget venter på de nye tegnene.
    expect(applied).toEqual([])
    expect(requested.at(-1)).toContain('П')
    let result = false
    await act(async () => {
      pending.get(slow.stack)!()
      result = await done
    })
    expect(result).toBe(true)
    expect(applied).toEqual([slow.stack])
    picker.unmount()
  })

  it('tar ikke valget i bruk når filen for nye tegn ikke kunne lastes', async () => {
    const picker = mountPicker()
    let done!: Promise<boolean>
    act(() => {
      done = picker.commit(slow, '', apply)
    })
    const deck = useEditorStore.getState().presentation!
    const [front, ...rest] = deck.slides
    useEditorStore.setState({ presentation: { ...deck, slides: [{ ...front, title: titleDoc('Привет') }, ...rest] } as typeof deck })
    await act(async () => {
      pending.get(slow.stack)!()
    })
    let result = true
    await act(async () => {
      pending.get(slow.stack)!(true)
      result = await done
    })
    expect(result).toBe(false)
    expect(applied).toEqual([])
    picker.unmount()
  })
})
