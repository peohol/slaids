import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from './Toaster'
import { appPage, useAppVersion } from '../../state/appVersion'
import { useEditorStore, type SaveStatus } from '../../state/store'

let host: HTMLDivElement | null = null
let root: Root | null = null
const reload = vi.spyOn(appPage, 'reload').mockImplementation(() => undefined)

beforeEach(() => {
  useAppVersion.setState({ outdated: false, dismissed: false })
  useEditorStore.getState().setSaveStatus('saved')
  reload.mockClear()
})
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  host = root = null
})

function renderToaster(): HTMLDivElement {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<Toaster />))
  return host
}

const notice = () => host!.querySelector('[data-testid="update-notice"]')
const button = (name: string) =>
  [...host!.querySelectorAll('button')].find((candidate) => candidate.textContent === name) ?? null

describe('varselet om ny versjon', () => {
  it('vises ikke før en ny versjon er funnet', () => {
    renderToaster()
    expect(notice()).toBeNull()
  })

  it('tilbyr å laste inn på nytt når alt er lagret', () => {
    useAppVersion.setState({ outdated: true })
    renderToaster()
    expect(notice()?.textContent).toContain('Alt er lagret')
    act(() => button('Last inn på nytt')!.click())
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('tilbyr ikke omlasting mens endringer ikke er lagret, og laster aldri inn av seg selv', () => {
    useAppVersion.setState({ outdated: true })
    renderToaster()
    for (const status of ['dirty', 'saving', 'error'] satisfies SaveStatus[]) {
      act(() => useEditorStore.getState().setSaveStatus(status))
      expect(notice()?.textContent).toContain('når endringene dine er lagret')
      expect(button('Last inn på nytt')).toBeNull()
    }
    // Knappen kommer når lagringen er ferdig.
    act(() => useEditorStore.getState().setSaveStatus('saved'))
    expect(button('Last inn på nytt')).not.toBeNull()
    expect(reload).not.toHaveBeenCalled()
  })

  it('laster ikke inn på nytt hvis en endring kom etter at varselet ble tegnet', () => {
    useAppVersion.setState({ outdated: true })
    renderToaster()
    const reloadButton = button('Last inn på nytt')!
    // Endringen er i lageret, men React har ikke tegnet på nytt ennå.
    useEditorStore.setState({ saveStatus: 'dirty' })
    reloadButton.click()
    expect(reload).not.toHaveBeenCalled()
  })

  it('kan legges bort', () => {
    useAppVersion.setState({ outdated: true })
    renderToaster()
    act(() => button('Senere')!.click())
    expect(notice()).toBeNull()
  })
})
