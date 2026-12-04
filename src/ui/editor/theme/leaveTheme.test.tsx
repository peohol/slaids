/**
 * Én regel for alle veier ut av en malendring (`useLeaveTheme`): mens malen
 * tas i bruk eller lagres, venter utgangen og avbrytingen; mens den endres,
 * spørres det; ellers går personen rett ut. Malens arbeid mot lageret er
 * byttet ut med løfter testen selv gjør ferdige.
 */

import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPresentation } from '../../../domain/presentation'
import type { ThemeTemplate } from '../../../domain/themeTemplate'
import { useEditorStore } from '../../../state/store'
import type { ThemeTemplateEdit } from '../useThemeTemplateEdit'
import type * as Templates from '../themeTemplates'

const calls = vi.hoisted(() => ({
  apply: [] as ((outcome: 'set') => void)[],
  save: [] as ((template: unknown) => void)[],
  restored: 0,
}))

vi.mock('../themeTemplates', async (original) => ({
  ...(await original<typeof Templates>()),
  applyThemeTemplateToOpenDeck: () => new Promise((resolve) => calls.apply.push(resolve)),
  updateThemeTemplateFromDeck: (template: ThemeTemplate) =>
    new Promise((resolve) => calls.save.push(() => resolve(template))),
  restoreTheme: () => {
    calls.restored += 1
    return true
  },
}))

const { ThemeWorkspaceScope, useLeaveTheme, useThemeEdit } = await import('./themeWorkspaceContext')

const TEMPLATE = { id: 'mal', name: 'Firma', own: true, visibility: 'private' } as unknown as ThemeTemplate

interface Handle {
  edit: ThemeTemplateEdit
  leave: (then: () => void) => void
}

function mount(): Handle {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const handle = {} as Handle
  function Probe() {
    const edit = useThemeEdit()
    const leave = useLeaveTheme()
    useEffect(() => {
      handle.edit = edit
      handle.leave = leave
    })
    return null
  }
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  act(() =>
    root.render(
      <ThemeWorkspaceScope>
        <Probe />
      </ThemeWorkspaceScope>,
    ),
  )
  return handle
}

const dialog = () => document.querySelector('[data-testid="confirm-dialog"]')

/** Gjør det eldste ventende kallet ferdig og la React ta det inn. */
async function finish<T>(pending: ((value: T) => void)[], value: T): Promise<void> {
  await act(async () => {
    pending.shift()!(value)
    await Promise.resolve()
  })
}

beforeEach(() => {
  calls.apply = []
  calls.save = []
  calls.restored = 0
  document.body.innerHTML = ''
  useEditorStore.getState().setPresentation(createPresentation({ title: 'Dekk' }))
})

describe('useLeaveTheme', () => {
  it('går rett ut uten en malendring', () => {
    const handle = mount()
    const left = vi.fn()
    act(() => handle.leave(left))
    expect(left).toHaveBeenCalledOnce()
    expect(dialog()).toBeNull()
  })

  it('venter mens malen tas i bruk, og spør når endringen er i gang', async () => {
    const handle = mount()
    let started!: Promise<void>
    act(() => {
      started = handle.edit.start(TEMPLATE)
    })
    expect(handle.edit.settling).toBe(true)

    // Utgang og avbryting mens malen fortsatt tas i bruk: ingenting skjer.
    const left = vi.fn()
    act(() => handle.leave(left))
    expect(left).not.toHaveBeenCalled()
    expect(dialog()).toBeNull()
    let cancelled = true
    act(() => {
      cancelled = handle.edit.cancel()
    })
    expect(cancelled).toBe(false)

    await finish(calls.apply, 'set')
    await act(() => started)
    expect(handle.edit.editing?.template).toBe(TEMPLATE)
    expect(handle.edit.settling).toBe(false)

    act(() => handle.leave(left))
    expect(left).not.toHaveBeenCalled()
    expect(dialog()).not.toBeNull()
  })

  it('venter mens malen lagres: verken utgang eller tilbakesetting', async () => {
    const handle = mount()
    act(() => void handle.edit.start(TEMPLATE))
    await finish(calls.apply, 'set')

    let saved!: Promise<boolean>
    act(() => {
      saved = handle.edit.save()
    })
    expect(handle.edit.settling).toBe(true)

    const left = vi.fn()
    act(() => handle.leave(left))
    expect(left).not.toHaveBeenCalled()
    expect(dialog()).toBeNull()
    act(() => void handle.edit.cancel())
    expect(calls.restored).toBe(0)

    await finish(calls.save, TEMPLATE)
    expect(await saved).toBe(true)
    expect(handle.edit.editing).toBeNull()
    act(() => handle.leave(left))
    expect(left).toHaveBeenCalledOnce()
  })
})
