import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from './Toaster'
import { appPage, useAppVersion } from '../../state/appVersion'
import { useEditorStore, type SaveStatus } from '../../state/store'
import { startAutosave } from '../../state/autosave'
import { addSlide, setPresentationTitle } from '../../domain/commands'
import { createPresentation } from '../../domain/presentation'
import type { Presentation } from '../../domain/types'
import type { SlaidsRepository } from '../../persistence/repository'
import { useToasts } from '../../state/toast'

let host: HTMLDivElement | null = null
let root: Root | null = null
const reload = vi.spyOn(appPage, 'reload').mockImplementation(() => undefined)

beforeEach(() => {
  useAppVersion.setState({ outdated: false, dismissed: false })
  useEditorStore.setState({ presentation: null, past: [], future: [], saveStatus: 'saved' })
  useToasts.setState({ toasts: [] })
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

  it('lagrer et angre-trinn som venter på sin side, før siden lastes inn på nytt', async () => {
    const saved: Presentation[] = []
    const repository = {
      savePresentation: vi.fn(async (presentation: Presentation) => {
        saved.push(presentation)
      }),
    } as unknown as SlaidsRepository
    const controller = startAutosave(repository, 5)
    const deck = createPresentation({ title: 'A' })
    useEditorStore.getState().setPresentation(deck)
    useEditorStore.getState().run('add', (current) => addSlide(current, { index: 1 }))
    useEditorStore.getState().selectSlide(deck.slides[1]!.id)
    expect(await controller.flush()).toBe(true)

    useAppVersion.setState({ outdated: true })
    renderToaster()
    // Den tilføyde siden er ikke den som vises, så angringen venter på den, og
    // så lenge står dokumentet som lagret.
    useEditorStore.getState().undo()
    expect(useEditorStore.getState().saveStatus).toBe('saved')
    await act(async () => button('Last inn på nytt')!.click())

    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(saved.at(-1)?.slides.map((slide) => slide.id)).toEqual(deck.slides.map((slide) => slide.id))
    controller.stop()
  })

  it('laster ikke inn på nytt når lagringen feiler', async () => {
    const repository = {
      savePresentation: vi.fn(async () => {
        throw new Error('Ingen forbindelse')
      }),
    } as unknown as SlaidsRepository
    const controller = startAutosave(repository, 5)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    useAppVersion.setState({ outdated: true })
    renderToaster()
    // En endring rett før trykket: varselet er ennå ikke tegnet på nytt.
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))
    await act(async () => button('Last inn på nytt')!.click())

    await vi.waitFor(() => expect(useEditorStore.getState().saveStatus).toBe('error'))
    expect(reload).not.toHaveBeenCalled()
    expect(notice()?.textContent).toContain('når endringene dine er lagret')
    controller.stop()
  })

  it('kan legges bort', () => {
    useAppVersion.setState({ outdated: true })
    renderToaster()
    act(() => button('Senere')!.click())
    expect(notice()).toBeNull()
  })
})
