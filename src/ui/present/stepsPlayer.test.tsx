/**
 * Presentasjonstrinn i spilleren (§ 24.1 E og F), i jsdom.
 *
 * Spilleren er den samme i lokal og offentlig visning, så den prøves her med
 * det rensede øyeblikksbildet den offentlige visningen får. Det som prøves, er
 * spillerens egen del: at «neste» og «forrige» går gjennom trinnene før de
 * blar, at hver sone får trinnets tilstand som attributter uten noe annet
 * rektangel, og at en slide uten trinn tegnes nøyaktig som før.
 */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTitledCard } from '../../domain/content'
import { createLeaf, createSplit } from '../../domain/layout'
import { createPresentation, createSlide } from '../../domain/presentation'
import { buildSharedSnapshot } from '../../domain/sharing'
import { sectionAt } from '../../domain/testDecks'
import type { ContentSlide, Presentation } from '../../domain/types'
import { PresentationPlayer } from './PresentationPlayer'

const first = createTitledCard('Spørsmål')
const second = createTitledCard('Svar')
const stepped: ContentSlide = {
  ...createSlide({ root: createSplit('x', [1, 1], [createLeaf(first), createLeaf(second)]) }),
  presentationSteps: {
    steps: [
      { id: 'st-1', actions: [{ kind: 'reveal', targets: [second.id] }] },
      { id: 'st-2', actions: [{ kind: 'highlight', targets: [second.id] }] },
    ],
  },
}
const plain = createSlide({ root: createSplit('x', [1, 1], [createLeaf(createTitledCard('A')), createLeaf(createTitledCard('B'))]) })

function deck(): Presentation {
  const presentation = createPresentation({ title: 'Trinn' })
  return { ...presentation, slides: [sectionAt(presentation, 0), stepped, plain] }
}

let container: HTMLDivElement | null = null
let root: Root | null = null

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
  }
})

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
})

function mount(startIndex = 0): HTMLElement {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root!.render(<PresentationPlayer deck={buildSharedSnapshot(deck())} startIndex={startIndex} onExit={null} />))
  return container
}

/** Et trykk, og tid nok til at overgangen er ferdig: et nytt trykk før det ville fullført den (§ 24.2 G). */
function press(key: string): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
  act(() => vi.advanceTimersByTime(1000))
}

function position(host: HTMLElement): string {
  const view = host.querySelector('[data-testid="present-view"]')!
  return `${view.getAttribute('data-page')}:${view.getAttribute('data-step')}/${view.getAttribute('data-step-count')}`
}

function zone(host: HTMLElement, contentTitle: string): HTMLElement {
  const zones = [...host.querySelectorAll<HTMLElement>('.slide-zone')]
  const found = zones.find((each) => each.textContent?.includes(contentTitle))
  if (!found) throw new Error(`fant ikke sonen «${contentTitle}»`)
  return found
}

describe('presentasjonstrinn i spilleren', () => {
  it('går gjennom trinnene før den blar, og tilbake til forrige side i dens siste trinn', () => {
    const host = mount()
    const forward = ['1:0/0', '2:0/2', '2:1/2', '2:2/2', '3:0/0']
    expect(position(host)).toBe(forward[0])
    for (const expected of forward.slice(1)) {
      press('ArrowRight')
      expect(position(host)).toBe(expected)
    }
    for (const expected of [...forward].reverse().slice(1)) {
      press('ArrowLeft')
      expect(position(host)).toBe(expected)
    }
    press('End')
    expect(position(host)).toBe('3:0/0')
    press('ArrowLeft')
    expect(position(host)).toBe('2:2/2')
    press('Home')
    expect(position(host)).toBe('1:0/0')
  })

  it('gir hver sone trinnets tilstand, og et skjult kort er utenfor rekkevidde uten å flytte seg', () => {
    const host = mount(1)
    const before = zone(host, 'Svar').getAttribute('style')
    expect(zone(host, 'Svar').dataset.elementState).toBe('hidden')
    expect(zone(host, 'Svar').hasAttribute('inert')).toBe(true)
    expect(zone(host, 'Svar').getAttribute('aria-hidden')).toBe('true')
    expect(zone(host, 'Spørsmål').dataset.elementState).toBe('visible')

    press('ArrowRight')
    expect(zone(host, 'Svar').dataset.elementState).toBe('visible')
    expect(zone(host, 'Svar').hasAttribute('inert')).toBe(false)

    press('ArrowRight')
    expect(zone(host, 'Svar').dataset.elementState).toBe('visible')
    expect(zone(host, 'Spørsmål').dataset.elementState).toBe('partial')
    expect(zone(host, 'Spørsmål').style.getPropertyValue('--slaids-level-1')).toBe('0.3')

    // Rektangelet er det samme i alle trinn: bare variablene skiller seg.
    const rect = (style: string | null) => style?.replace(/--slaids-[a-z0-9-]+:[^;]*;?/g, '').trim()
    expect(rect(zone(host, 'Svar').getAttribute('style'))).toBe(rect(before))
  })

  it('tegner en side uten trinn nøyaktig som før, uten trinnattributter', () => {
    const host = mount(2)
    expect(position(host)).toBe('3:0/0')
    for (const each of host.querySelectorAll('.slide-zone')) {
      expect(each.hasAttribute('data-element-state')).toBe(false)
      expect(each.getAttribute('style')).not.toContain('--slaids-')
    }
  })

})
