import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { overrideKey, parseDocument, serializeDocument } from '../../../../src/domain/mesh'
import { Panel } from './Panel'
import { useStore } from './store'

const initial = useStore.getState()
let host: HTMLDivElement | null = null
let root: Root | null = null

// jsdom mangler rulling; panelet ruller til toppen ved modusbytte.
Element.prototype.scrollTo ??= () => {}
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeEach(() => useStore.setState(initial, true))
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  host = root = null
})

function render() {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<Panel />))
  return host
}

/** Verdien hvert skyvefelt i «Valgt punkt» viser, etter etikett. */
function sliders(container: HTMLElement) {
  return Object.fromEntries(
    [...container.querySelectorAll<HTMLInputElement>('.slider input[type=range]')].map((input) => [
      container.querySelector(`label[for="${input.id}"]`)!.textContent,
      Number(input.value),
    ]),
  )
}

describe('punktets egen fargevariasjon i panelet', () => {
  it('viser gradientens verdier, merket som felles, for egenskaper punktet ikke overstyrer', () => {
    // Som en importert definisjon med bare fargetonen overstyrt for midtpunktet.
    const base = useStore.getState().docs.animated
    const imported = parseDocument(
      serializeDocument({ ...base, animation: { ...base.animation!, overrides: { [overrideKey(1, 1)]: { hue: 90 } } } }),
    )
    if (!imported.ok) throw new Error('ugyldig definisjon')
    useStore.setState({ mode: 'animated' })
    useStore.getState().setDocument(imported.document)
    useStore.getState().select(1 * base.mesh.cols + 1)
    const values = sliders(render())
    const global = imported.document.animation!.color
    expect(values['Fargetone']).toBe(90)
    expect(values['Fargestyrke (felles)']).toBeCloseTo(global.chroma, 6)
    expect(values['Lyshet (felles)']).toBeCloseTo(global.lightness, 6)
  })
})
