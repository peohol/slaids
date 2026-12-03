import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMesh } from '../../../domain/mesh/model'
import { meshFillJson, normalizeMeshFill, type MeshFill } from '../../../domain/meshFill'
import { MeshImportDialog } from '../fill/MeshImportDialog'
import { MeshEditor } from './MeshEditor'

/**
 * Mesh-editoren som eieren ser den: hver ferdige endring kommer som ett kall
 * (ett angresteg), et utkast fra en glidebryter kommer først når den slippes,
 * og Escape eller en endring utenfra (angre) tar utkastet bort.
 */

function startFill(): MeshFill {
  const result = normalizeMeshFill({
    type: 'mesh',
    mesh: createMesh(3, 3, (row, col) => ({ l: 0.4 + 0.1 * row, c: 0.08, h: 40 * col })),
    animation: null,
    aspectRatio: null,
  })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

let host: HTMLDivElement | null = null
let root: Root | null = null
let owner: { value: MeshFill; set: (fill: MeshFill) => void; interrupt: () => void } | null = null
const changes = vi.fn<(fill: MeshFill) => void>()

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  host = root = owner = null
  changes.mockReset()
  document.body.innerHTML = ''
})

function render(): void {
  function Owner() {
    const [value, setValue] = useState(startFill)
    const [interruptions, setInterruptions] = useState(0)
    owner = { value, set: setValue, interrupt: () => setInterruptions((n) => n + 1) }
    return (
      <MeshEditor
        value={value}
        interruptions={interruptions}
        onChange={(fill) => {
          changes(fill)
          setValue(fill)
        }}
      />
    )
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<Owner />))
}

const byTestId = <T extends HTMLElement = HTMLElement>(id: string) => {
  const element = document.querySelector<T>(`[data-testid="${id}"]`)
  if (!element) throw new Error(`Fant ikke ${id}`)
  return element
}

function setValue(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  act(() => {
    const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const fire = (element: EventTarget, type: string) => act(() => void element.dispatchEvent(new Event(type, { bubbles: true })))
const pressEscape = () => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
const hex = () => byTestId<HTMLInputElement>('mesh-node-hex').value

describe('mesh-editoren', () => {
  it('en glidebryter som dras, er ett utkast og blir én endring når den slippes', () => {
    render()
    const before = hex()
    const lightness = byTestId<HTMLInputElement>('mesh-node-lightness')
    setValue(lightness, '0.6')
    setValue(lightness, '0.7')
    expect(changes).not.toHaveBeenCalled()
    expect(hex()).not.toBe(before)
    fire(lightness, 'pointerup')
    expect(changes).toHaveBeenCalledTimes(1)
    expect(changes.mock.calls[0][0].mesh.nodes[0].color.l).toBe(0.7)
    // Å slippe igjen er ingen ny endring.
    fire(lightness, 'blur')
    expect(changes).toHaveBeenCalledTimes(1)
  })

  it('Escape og en endring utenfra tar utkastet bort', () => {
    render()
    const before = hex()
    const hue = byTestId<HTMLInputElement>('mesh-node-hue')
    setValue(hue, '200')
    expect(hex()).not.toBe(before)
    pressEscape()
    expect(hex()).toBe(before)
    fire(hue, 'pointerup')
    expect(changes).not.toHaveBeenCalled()

    setValue(hue, '120')
    act(() => owner!.interrupt())
    expect(hex()).toBe(before)
    fire(hue, 'pointerup')
    expect(changes).not.toHaveBeenCalled()
  })

  it('heksfeltet lagrer bare en annen farge', () => {
    render()
    const field = byTestId<HTMLInputElement>('mesh-node-hex')
    setValue(field, hex())
    act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(changes).not.toHaveBeenCalled()
    setValue(field, '3366cc')
    act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(changes).toHaveBeenCalledTimes(1)
    expect(hex()).toBe('#3366cc')
  })

  it('en farge skjermen ikke kan vise, merkes og rettes med én endring', () => {
    render()
    const chroma = byTestId<HTMLInputElement>('mesh-node-chroma')
    setValue(chroma, chroma.max)
    fire(chroma, 'pointerup')
    expect(document.querySelector('[data-testid="mesh-node-gamut"]')).not.toBeNull()
    act(() => byTestId('mesh-node-gamut-fix').click())
    expect(changes).toHaveBeenCalledTimes(2)
    expect(document.querySelector('[data-testid="mesh-node-gamut"]')).toBeNull()
  })

  it('rader, kolonner og blanding er én endring hver, og grensene stenger knappene', () => {
    render()
    act(() => byTestId('mesh-rows-more').click())
    expect(changes).toHaveBeenCalledTimes(1)
    expect(owner!.value.mesh.rows).toBe(4)
    act(() => byTestId('mesh-cols-less').click())
    expect(owner!.value.mesh.cols).toBe(2)
    expect(byTestId<HTMLButtonElement>('mesh-cols-less').disabled).toBe(true)
    act(() => byTestId('mesh-blend-linear').click())
    expect(owner!.value.mesh.interpolation).toBe('linear')
    // Det som alt gjelder, er ingen endring.
    act(() => byTestId('mesh-blend-linear').click())
    expect(changes).toHaveBeenCalledTimes(3)
  })

  it('et valgt punkt som ikke finnes etter at rutenettet er mindre, blir det siste', () => {
    render()
    const select = byTestId<HTMLSelectElement>('mesh-node-select')
    act(() => {
      select.value = '8'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    act(() => byTestId('mesh-rows-less').click())
    expect(byTestId<HTMLSelectElement>('mesh-node-select').value).toBe('5')
  })
})

describe('importen', () => {
  function renderImport(onImport: (fill: MeshFill, name: string) => void): void {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root!.render(<MeshImportDialog open onOpenChange={() => undefined} onImport={onImport} />))
  }

  it('forklarer det som ikke holder, og gir videre det som gjør, med navnet', () => {
    const imported = vi.fn()
    renderImport(imported)
    const text = byTestId<HTMLTextAreaElement>('mesh-import-text')
    setValue(text, '{ ikke json')
    act(() => byTestId('mesh-import-submit').click())
    expect(byTestId('mesh-import-error').textContent).toMatch(/JSON/)
    expect(imported).not.toHaveBeenCalled()

    setValue(text, meshFillJson(startFill(), 'Hav'))
    expect(document.querySelector('[data-testid="mesh-import-error"]')).toBeNull()
    act(() => byTestId('mesh-import-submit').click())
    expect(imported).toHaveBeenCalledTimes(1)
    expect(imported.mock.calls[0][1]).toBe('Hav')
    expect((imported.mock.calls[0][0] as MeshFill).mesh).toEqual(startFill().mesh)
  })
})
