import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { enableGradientFillsTrial, type Fill } from '../../../domain/fill'
import type { Gradient } from '../../../domain/gradient'
import { BUILT_IN_GRADIENTS, type SavedGradient } from '../../../domain/gradientLibrary'
import type * as Library from '../../../state/gradientLibrary'
import { saveNewGradient, updateSavedGradient, useGradientLibrary } from '../../../state/gradientLibrary'
import { FillPicker } from './FillPicker'

// Lageret holdes: hver lagring svarer først når testen sier det.
vi.mock('../../../state/gradientLibrary', async (original) => ({
  ...(await original<typeof Library>()),
  ensureGradientLibrary: vi.fn(),
  saveNewGradient: vi.fn(),
  updateSavedGradient: vi.fn(),
}))

const hav = BUILT_IN_GRADIENTS[0].gradient
function entry(id: string, name: string, gradient: Gradient): SavedGradient {
  return { id, name, gradient, createdAt: '2026-12-02T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z' }
}

const mine = entry('mine', 'Mitt hav', hav)

let host: HTMLDivElement | null = null
let root: Root | null = null

beforeAll(() => enableGradientFillsTrial())

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  host = null
  root = null
  document.body.innerHTML = ''
  vi.mocked(saveNewGradient).mockReset()
  vi.mocked(updateSavedGradient).mockReset()
})

/** En lagring som venter, og som svarer – med gradienten den ble bedt om å lagre – når `resolve` kalles. */
function heldSave(): (id: string) => Promise<void> {
  let resolve: (saved: SavedGradient) => void = () => undefined
  vi.mocked(saveNewGradient).mockReturnValue(new Promise((done) => (resolve = done)))
  return async (id) => {
    const [name, gradient] = vi.mocked(saveNewGradient).mock.calls[0]
    const saved = entry(id, name, gradient)
    await act(async () => {
      useGradientLibrary.setState({ saved: [mine, saved] })
      resolve(saved)
    })
  }
}

/** Fyllet slik dokumentet har det, og en vei til å endre det utenfra (kontekstmenyen, angre). */
let document_: { value: Fill; set: (fill: Fill) => void } | null = null

function render(saved: SavedGradient[] = [mine]): void {
  useGradientLibrary.setState({ owner: null, status: 'ready', saved })
  function Owner() {
    const [value, setValue] = useState<Fill>('#ffffff')
    document_ = { value, set: setValue }
    return <FillPicker target="test" value={value} onSelect={setValue} />
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<Owner />))
}

/** Endre fyllet utenfra, som kontekstmenyen eller angre gjør. */
const setFromOutside = (fill: Fill) => act(() => document_!.set(fill))
const current = () => document_!.value

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const click = (element: HTMLElement | null) =>
  act(() => {
    if (!element) throw new Error('Fant ikke elementet')
    element.click()
  })
const saveOriginLabel = () => byTestId('gradient-save-origin')?.textContent ?? null

/** Velg «Mitt hav» fra biblioteket og åpne editoren. */
function chooseMineAndEdit(): void {
  click(byTestId('fill-mode-gradient'))
  click(document.querySelector(`[data-gradient-id="${mine.id}"]`))
  click(byTestId('fill-gradient-edit'))
}

function type(input: HTMLInputElement, text: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function startSavingNew(name: string): void {
  click(byTestId('gradient-save-new'))
  type(byTestId('gradient-save-name') as HTMLInputElement, name)
  act(() => (byTestId('gradient-save-form') as HTMLFormElement).requestSubmit())
}

/** Det samme fyllet som `fill`, som et annet objekt – slik et valg av en annen gradient med lik definisjon gir. */
const sameValue = (fill: Fill): Fill => structuredClone(fill)

describe('«Lagre i …» i fargevelgeren', () => {
  it('en lagring som svarer etter at fyllet er endret, tar ikke over opphavet', async () => {
    render()
    chooseMineAndEdit()
    const resolve = heldSave()
    startSavingNew('Kopi')
    // Fyllet endres mens lagringen er på vei.
    click(byTestId('gradient-reverse'))
    await resolve('kopi')
    // Det som redigeres, kom fortsatt fra «Mitt hav».
    expect(saveOriginLabel()).toBe('Lagre i «Mitt hav»')
  })

  it('en lagring som svarer etter at editoren er lukket, blir ikke noe opphav', async () => {
    render()
    chooseMineAndEdit()
    click(byTestId('gradient-reverse'))
    const resolve = heldSave()
    startSavingNew('Kopi')
    click(byTestId('gradient-dialog-done'))
    expect(byTestId('gradient-dialog')).toBeNull()
    await resolve('kopi')

    click(byTestId('fill-gradient-edit'))
    expect(saveOriginLabel()).toBe('Lagre i «Mitt hav»')
    click(byTestId('gradient-reverse'))
    expect(saveOriginLabel()).not.toBe('Lagre i «Kopi»')
  })

  it('lik verdi er ikke opphav: B fra kontekstmenyen, snudd til det samme som A, tilbyr aldri «Lagre i A»', () => {
    render()
    click(byTestId('fill-mode-gradient'))
    click(document.querySelector(`[data-gradient-id="${mine.id}"]`))
    // B fra kontekstmenyen er A snudd.
    click(byTestId('fill-gradient-edit'))
    click(byTestId('gradient-reverse'))
    const b = sameValue(current())
    click(byTestId('gradient-dialog-done'))
    setFromOutside(sameValue(hav))
    setFromOutside(b)
    // B snudd i editoren er lik A – men en endring av B.
    click(byTestId('fill-gradient-edit'))
    click(byTestId('gradient-reverse'))
    expect(saveOriginLabel()).toBeNull()
    click(byTestId('gradient-reverse'))
    expect(saveOriginLabel()).toBeNull()
  })

  it('to gradienter med samme definisjon: den andre fra kontekstmenyen får ikke den førstes «Lagre i …»', () => {
    const twin = entry('tvilling', 'Tvilling', structuredClone(hav))
    render([mine, twin])
    click(byTestId('fill-mode-gradient'))
    click(document.querySelector(`[data-gradient-id="${mine.id}"]`))
    setFromOutside(twin.gradient)
    click(byTestId('fill-gradient-edit'))
    click(byTestId('gradient-reverse'))
    expect(saveOriginLabel()).toBeNull()
  })

  it('angre tilbake til et fyll gradienten ga, gjør den til opphavet igjen', () => {
    render()
    chooseMineAndEdit()
    const chosen = current()
    click(byTestId('gradient-reverse'))
    expect(saveOriginLabel()).toBe('Lagre i «Mitt hav»')
    // Kontekstmenyen, så angre to ganger: nettopp det fyllet som var der.
    setFromOutside(sameValue(hav))
    expect(saveOriginLabel()).toBeNull()
    setFromOutside(chosen)
    click(byTestId('gradient-reverse'))
    expect(saveOriginLabel()).toBe('Lagre i «Mitt hav»')
  })

  it('en lagring som svarer etter et nyere valg med lik verdi, tar ikke over', async () => {
    render()
    chooseMineAndEdit()
    click(byTestId('gradient-reverse'))
    const resolve = heldSave()
    startSavingNew('Kopi')
    // Et nytt valg av det samme fyllet, fra kontekstmenyen, mens lagringen er på vei.
    setFromOutside(sameValue(current()))
    await resolve('kopi')
    click(byTestId('gradient-reverse'))
    expect(saveOriginLabel()).not.toBe('Lagre i «Kopi»')
  })
})

describe('nytt navn i biblioteket', () => {
  it('to raske navneendringer: den siste gjelder, også tilbake til det første navnet før svaret kom', async () => {
    let answer: () => void = () => undefined
    vi.mocked(updateSavedGradient).mockImplementation(
      (saved, change) =>
        new Promise((done) => (answer = () => done({ ...saved, name: change.name ?? saved.name }))),
    )
    render()
    click(byTestId('fill-mode-gradient'))
    click(byTestId('gradient-library-manage'))
    const field = () => byTestId('gradient-library-name') as HTMLInputElement
    const enter = () =>
      act(() => field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))

    type(field(), 'Fjorden')
    enter()
    // Svaret er ikke kommet: feltet viser det som er sendt, ikke det gamle.
    expect(field().value).toBe('Fjorden')
    type(field(), 'Mitt hav')
    enter()
    expect(vi.mocked(updateSavedGradient).mock.calls.map(([, change]) => change.name)).toEqual(['Fjorden', 'Mitt hav'])
    await act(async () => answer())
    expect(field().value).toBe('Mitt hav')
  })
})
