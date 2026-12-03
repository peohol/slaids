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

  it('Escape og angre legger utkastet tilbake, og resten av den samme bevegelsen gjør ingenting', () => {
    render()
    const before = hex()
    const hue = byTestId<HTMLInputElement>('mesh-node-hue')
    fire(hue, 'pointerdown')
    setValue(hue, '200')
    expect(hex()).not.toBe(before)
    pressEscape()
    expect(hex()).toBe(before)
    // Pekeren er fortsatt nede og beveger seg videre før den slippes.
    setValue(hue, '210')
    expect(hex()).toBe(before)
    fire(hue, 'pointerup')
    fire(hue, 'focusout')
    expect(changes).not.toHaveBeenCalled()

    fire(hue, 'pointerdown')
    setValue(hue, '120')
    act(() => owner!.interrupt())
    expect(hex()).toBe(before)
    setValue(hue, '130')
    fire(hue, 'pointerup')
    expect(changes).not.toHaveBeenCalled()

    // Den neste bevegelsen virker som vanlig.
    fire(hue, 'pointerdown')
    setValue(hue, '140')
    fire(hue, 'pointerup')
    expect(changes).toHaveBeenCalledTimes(1)
  })

  it('en bevegelse nettleseren avbryter, lagres ikke – heller ikke når fokus går etterpå', () => {
    render()
    const before = hex()
    const chroma = byTestId<HTMLInputElement>('mesh-node-chroma')
    for (const cancel of ['pointercancel', 'lostpointercapture']) {
      fire(chroma, 'pointerdown')
      setValue(chroma, '0.2')
      fire(chroma, cancel)
      expect(hex()).toBe(before)
      fire(chroma, 'focusout')
      expect(changes).not.toHaveBeenCalled()
    }
  })

  it('piltastene: hvert trykk er ett angresteg, en holdt tast er ett, og Escape stopper resten av den', () => {
    render()
    const lightness = byTestId<HTMLInputElement>('mesh-node-lightness')
    const key = (type: 'keydown' | 'keyup', name: string, repeat = false) =>
      act(() => void lightness.dispatchEvent(new KeyboardEvent(type, { key: name, repeat, bubbles: true })))
    const press = (value: string, repeat = false) => {
      key('keydown', 'ArrowRight', repeat)
      setValue(lightness, value)
    }

    // To trykk: to endringer.
    press('0.45')
    key('keyup', 'ArrowRight')
    press('0.46')
    key('keyup', 'ArrowRight')
    expect(changes).toHaveBeenCalledTimes(2)

    // Holdt: én endring.
    press('0.47')
    press('0.48', true)
    press('0.49', true)
    key('keyup', 'ArrowRight')
    expect(changes).toHaveBeenCalledTimes(3)
    expect(owner!.value.mesh.nodes[0].color.l).toBe(0.49)

    // Holdt, så Escape: resten av den holdte tasten gjør ingenting.
    const before = hex()
    press('0.6')
    pressEscape()
    key('keyup', 'Escape')
    press('0.61', true)
    expect(hex()).toBe(before)
    key('keyup', 'ArrowRight')
    expect(changes).toHaveBeenCalledTimes(3)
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
  function renderImport(onImport: (fill: MeshFill, name: string) => void, open = true): void {
    if (!host) {
      host = document.createElement('div')
      document.body.append(host)
      root = createRoot(host)
    }
    act(() => root!.render(<MeshImportDialog open={open} onOpenChange={() => undefined} onImport={onImport} />))
  }

  /** En fil som svarer først når testen sier det. */
  function heldFile(name: string): { file: File; answer: () => Promise<void> } {
    let resolve: (text: string) => void = () => undefined
    const text = new Promise<string>((done) => (resolve = done))
    const file = new File(['x'], `${name}.json`, { type: 'application/json' })
    Object.defineProperty(file, 'text', { value: () => text })
    return { file, answer: () => act(async () => resolve(meshFillJson(startFill(), name))) }
  }

  function choose(file: File): void {
    const input = byTestId<HTMLInputElement>('mesh-import-file')
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    fire(input, 'change')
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

  it('bare den siste filen gjelder, også når den eldre svarer sist', async () => {
    const imported = vi.fn()
    renderImport(imported)
    const a = heldFile('A')
    const b = heldFile('B')
    choose(a.file)
    choose(b.file)
    await b.answer()
    await a.answer()
    expect(imported).toHaveBeenCalledTimes(1)
    expect(imported.mock.calls[0][1]).toBe('B')
  })

  it('tekst som skrives etter at en fil er valgt, vinner over filen', async () => {
    const imported = vi.fn()
    renderImport(imported)
    const a = heldFile('A')
    choose(a.file)
    setValue(byTestId<HTMLTextAreaElement>('mesh-import-text'), 'noe annet')
    await a.answer()
    expect(imported).not.toHaveBeenCalled()
    expect(byTestId<HTMLTextAreaElement>('mesh-import-text').value).toBe('noe annet')
  })

  it('en fil som svarer etter at dialogen er lukket, brukes aldri', async () => {
    const imported = vi.fn()
    renderImport(imported)
    const a = heldFile('A')
    choose(a.file)
    renderImport(imported, false)
    await a.answer()
    expect(imported).not.toHaveBeenCalled()

    // Og heller ikke når dialogen er borte.
    renderImport(imported)
    const b = heldFile('B')
    choose(b.file)
    act(() => root!.unmount())
    root = null
    await b.answer()
    expect(imported).not.toHaveBeenCalled()
  })

  it('«Velg fil …» er en knapp som kan nås med tastaturet og åpner filvelgeren', () => {
    renderImport(vi.fn())
    const button = byTestId<HTMLButtonElement>('mesh-import-choose')
    expect(button.tagName).toBe('BUTTON')
    expect(button.tabIndex).toBe(0)
    const opened = vi.spyOn(byTestId<HTMLInputElement>('mesh-import-file'), 'click')
    act(() => button.click())
    expect(opened).toHaveBeenCalledTimes(1)
  })
})
