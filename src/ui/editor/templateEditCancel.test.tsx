/**
 * «Avbryt» i en malendring setter temaet tilbake slik det var før endringen
 * startet – også når logofilen er byttet ut uten angresteg mens endringen
 * pågikk (bildeoptimalisering), og uten logo når filen er slettet for godt.
 * Avviser kommandoen gjenopprettingen, fortsetter malendringen. Så lenge den
 * pågår, holdes logofilen fra før hel.
 */

import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyThemeTemplate, registerAsset, removeThemeLogo, replaceAssetUses, setThemeLogo } from '../../domain/commands'
import { createPresentation } from '../../domain/presentation'
import type { Result } from '../../domain/result'
import { themeTemplateContent, type ThemeTemplate } from '../../domain/themeTemplate'
import type { AssetRef } from '../../domain/types'
import { useEditorStore } from '../../state/store'
import type * as Toast from '../../state/toast'
import type * as Templates from './themeTemplates'

const info = vi.hoisted(() => vi.fn())
vi.mock('../../state/toast', async (original) => {
  const actual = await original<typeof Toast>()
  return { ...actual, notify: { ...actual.notify, info, error: vi.fn() } }
})
vi.mock('./themeTemplates', async (original) => ({
  ...(await original<typeof Templates>()),
  // Malen tas i bruk med en gang: temaet blir malens, uten logo.
  applyThemeTemplateToOpenDeck: (template: ThemeTemplate) =>
    Promise.resolve(
      useEditorStore.getState().run('mal', (current) => applyThemeTemplate(current, template.content, null)) ? 'set' : 'failed',
    ),
}))

const { useThemeTemplateEdit } = await import('./useThemeTemplateEdit')
const { RESTORED_WITHOUT_LOGO } = await import('./themeTemplates')

const LOGO: AssetRef = { id: 'a_logo', name: 'logo.png', mimeType: 'image/png', byteSize: 9000, width: 400, height: 200, isVector: false }
const OPTIMIZED: AssetRef = { ...LOGO, id: 'a_small', byteSize: 900, width: 200, height: 100 }

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

const deck = unwrap(setThemeLogo(unwrap(registerAsset(createPresentation({ title: 'Firma' }), LOGO)), LOGO.id))
const TEMPLATE: ThemeTemplate = {
  id: 'mal',
  name: 'Ren',
  visibility: 'private',
  own: true,
  content: themeTemplateContent(createPresentation({ title: 'Ren' })).content,
  createdAt: '2026-12-04T00:00:00Z',
  updatedAt: '2026-12-04T00:00:00Z',
}

const handle: { current: ReturnType<typeof useThemeTemplateEdit> | null } = { current: null }
function Harness() {
  const value = useThemeTemplateEdit()
  useEffect(() => {
    handle.current = value
  })
  return null
}
const edit = {
  get current() {
    if (!handle.current) throw new Error('Ikke tegnet')
    return handle.current
  },
}

async function editing(): Promise<void> {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  useEditorStore.getState().setPresentation(deck)
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<Harness />))
  await act(async () => edit.current.start(TEMPLATE))
  expect(edit.current.editing?.template.id).toBe('mal')
  expect(useEditorStore.getState().presentation?.theme.logo).toBeUndefined()
}

afterEach(() => {
  info.mockClear()
  document.body.innerHTML = ''
})

describe('avbrutt malendring', () => {
  it('holder logofilen fra før hel mens endringen pågår, og slipper den etterpå', async () => {
    await editing()
    expect(useEditorStore.getState().retainedAssets.get('theme-template-edit')).toEqual([LOGO.id])
    act(() => {
      edit.current.cancel()
    })
    expect(useEditorStore.getState().retainedAssets.has('theme-template-edit')).toBe(false)
  })

  it('setter logoen tilbake der den står etter at filen er byttet ut uten angresteg', async () => {
    await editing()
    // Optimaliseringen bytter filen ut og melder hvor den står nå.
    const current = useEditorStore.getState().presentation!
    const replaced = unwrap(replaceAssetUses(current, { fromId: LOGO.id, to: OPTIMIZED }))
    act(() => useEditorStore.getState().replaceDocument(replaced, new Map([[LOGO.id, OPTIMIZED.id]])))

    let ended = false
    act(() => {
      ended = edit.current.cancel()
    })
    expect(ended).toBe(true)
    expect(edit.current.editing).toBeNull()
    expect(useEditorStore.getState().presentation?.theme.logo).toMatchObject({ assetId: OPTIMIZED.id, aspect: 2 })
    expect(info).not.toHaveBeenCalled()
  })

  it('setter resten tilbake uten logo når filen er slettet for godt, og sier fra', async () => {
    await editing()
    const current = useEditorStore.getState().presentation!
    const deleted = { ...current, assets: current.assets.filter((asset) => asset.id !== LOGO.id) }
    act(() => useEditorStore.getState().replaceDocument(deleted))

    let ended = false
    act(() => {
      ended = edit.current.cancel()
    })
    expect(ended).toBe(true)
    expect(useEditorStore.getState().presentation?.theme.logo).toBeUndefined()
    expect(useEditorStore.getState().presentation?.theme).toEqual(unwrap(removeThemeLogo(deck)).theme)
    expect(info).toHaveBeenCalledWith(RESTORED_WITHOUT_LOGO)
  })

  it('fortsetter malendringen når gjenopprettingen avvises', async () => {
    await editing()
    const run = useEditorStore.getState().run
    useEditorStore.setState({ run: () => false })
    try {
      let ended = true
      act(() => {
        ended = edit.current.cancel()
      })
      expect(ended).toBe(false)
      expect(edit.current.editing?.template.id).toBe('mal')
    } finally {
      useEditorStore.setState({ run })
    }
  })
})
