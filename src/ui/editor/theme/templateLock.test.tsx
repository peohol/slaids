/**
 * Sperren for maloperasjoner står i den felles økten, ikke i Maler-fanen: en
 * mal som tas i bruk (her treg, som når logoen kopieres), sperrer de andre
 * malene også etter at fanen er byttet bort og tilbake. Å bytte fane er ikke
 * sperret.
 */

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { createPresentation } from '../../../domain/presentation'
import { themeTemplateContent, type ThemeTemplate } from '../../../domain/themeTemplate'
import { useEditorStore } from '../../../state/store'
import type * as Templates from '../themeTemplates'

const deck = createPresentation({ title: 'Dekk' })
const template = (id: string, name: string): ThemeTemplate => ({
  id,
  name,
  visibility: 'private',
  own: true,
  content: themeTemplateContent(deck).content,
  createdAt: '2026-12-04T00:00:00Z',
  updatedAt: '2026-12-04T00:00:00Z',
})
const TEMPLATES = [template('a', 'Firma'), template('b', 'Annen')]

const applied = vi.hoisted(() => ({ pending: [] as (() => void)[], count: 0 }))

vi.mock('../../../persistence/activeRepository', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  themeTemplates: { listThemeTemplates: () => Promise.resolve(TEMPLATES) },
}))
vi.mock('../themeTemplates', async (original) => ({
  ...(await original<typeof Templates>()),
  applyThemeTemplateToOpenDeck: () => {
    applied.count += 1
    return new Promise((resolve) => applied.pending.push(() => resolve('set')))
  },
}))

const { ThemeWorkspaceScope, useThemeEdit } = await import('./themeWorkspaceContext')
const { ThemeTemplates } = await import('../ThemeTemplates')

/** Maler-fanen, som kan byttes bort og tilbake. */
function Workspace({ shown }: { shown: boolean }) {
  const edit = useThemeEdit()
  const presentation = useEditorStore((state) => state.presentation)
  return shown && presentation ? <ThemeTemplates presentation={presentation} edit={edit} /> : null
}

const applyButtons = () => [...document.querySelectorAll<HTMLButtonElement>('[data-testid="theme-template-apply"]')]

describe('Maler-fanen', () => {
  it('sperrer de andre malene mens én tas i bruk, også etter et fanebytte', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    useEditorStore.getState().setPresentation(deck)
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    const showTab = (shown: boolean) =>
      root.render(
        <ThemeWorkspaceScope>
          <Workspace shown={shown} />
        </ThemeWorkspaceScope>,
      )
    await act(async () => showTab(true))
    expect(applyButtons()).toHaveLength(2)

    act(() => applyButtons()[0].click())
    expect(applied.count).toBe(1)
    expect(applyButtons().every((button) => button.disabled)).toBe(true)

    // Fanen byttes bort og tilbake mens malen fortsatt tas i bruk.
    act(() => showTab(false))
    await act(async () => showTab(true))
    expect(applyButtons()).toHaveLength(2)
    expect(applyButtons().every((button) => button.disabled)).toBe(true)
    expect(applyButtons()[0].getAttribute('aria-busy')).toBe('true')
    act(() => applyButtons()[1].click())
    expect(applied.count).toBe(1)

    await act(async () => applied.pending.shift()!())
    expect(applyButtons().every((button) => !button.disabled)).toBe(true)
    act(() => root.unmount())
  })
})
