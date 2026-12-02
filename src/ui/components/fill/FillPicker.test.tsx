import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { enableGradientFillsTrial, type Fill } from '../../../domain/fill'
import type { Gradient } from '../../../domain/gradient'
import { BUILT_IN_GRADIENTS, type SavedGradient } from '../../../domain/gradientLibrary'
import type * as Library from '../../../state/gradientLibrary'
import { saveNewGradient, useGradientLibrary } from '../../../state/gradientLibrary'
import { FillPicker } from './FillPicker'

// Lageret holdes: hver lagring svarer først når testen sier det.
vi.mock('../../../state/gradientLibrary', async (original) => ({
  ...(await original<typeof Library>()),
  ensureGradientLibrary: vi.fn(),
  saveNewGradient: vi.fn(),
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

function render(): void {
  useGradientLibrary.setState({ owner: null, status: 'ready', saved: [mine] })
  function Owner() {
    const [value, setValue] = useState<Fill>('#ffffff')
    return <FillPicker target="test" value={value} onSelect={setValue} />
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<Owner />))
}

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

function startSavingNew(name: string): void {
  click(byTestId('gradient-save-new'))
  const input = byTestId('gradient-save-name') as HTMLInputElement
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, name)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  act(() => (byTestId('gradient-save-form') as HTMLFormElement).requestSubmit())
}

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
})
