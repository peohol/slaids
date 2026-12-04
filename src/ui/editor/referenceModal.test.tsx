/**
 * Referansevinduets valg av henvisningsstil.
 *
 * Valget er presentasjonens eget: det skrives inn i dokumentet som én angrebar
 * endring, og brukerens standardvalg rører det ikke. Sletting av en referanse
 * skjer uten bekreftelse, fordi den kan angres.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createPresentation } from '../../domain/presentation'
import { useEditorStore } from '../../state/store'
import { useUserSettings } from '../../state/userSettings'
import { ReferenceModal } from './ReferenceModal'

let container: HTMLDivElement | null = null
let root: Root | null = null

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
  useEditorStore.getState().setPresentation(null)
  useUserSettings.setState({ citationStyle: 'numbered' })
})

function render(): void {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root!.render(<ReferenceModal open onOpenChange={() => {}} />))
}

function select(): HTMLSelectElement {
  const found = document.querySelector<HTMLSelectElement>('[data-testid="citation-style"]')
  if (!found) throw new Error('fant ikke valget')
  return found
}

function choose(value: string): void {
  act(() => {
    select().value = value
    select().dispatchEvent(new Event('change', { bubbles: true }))
  })
}

describe('ReferenceModal', () => {
  it('viser og endrer presentasjonens egen stil, uavhengig av standardvalget, som én angrebar endring', () => {
    useUserSettings.setState({ citationStyle: 'author-year' })
    useEditorStore.getState().setPresentation({
      ...createPresentation({ title: 'Dekk' }),
      references: [{ id: 'r1', title: 'Kilde', authors: 'Hansen', year: '', url: '' }],
    })
    render()
    expect(select().value).toBe('numbered')
    expect([...select().options].map((option) => option.textContent)).toEqual(['Nummerert', 'Forfatter, år'])

    choose('author-year')
    expect(useEditorStore.getState().presentation?.citationStyle).toBe('author-year')
    expect(select().value).toBe('author-year')

    act(() => useEditorStore.getState().undo())
    expect(useEditorStore.getState().presentation).not.toHaveProperty('citationStyle')
    expect(select().value).toBe('numbered')
  })

  it('sletter en referanse uten å spørre', () => {
    useEditorStore.getState().setPresentation({
      ...createPresentation({ title: 'Dekk' }),
      references: [{ id: 'r1', title: 'Kilde', authors: 'Hansen', year: '2024', url: '' }],
    })
    render()
    act(() => document.querySelector<HTMLButtonElement>('[data-testid="delete-reference"]')!.click())
    expect(document.querySelector('[data-testid="confirm-dialog"]')).toBeNull()
    expect(useEditorStore.getState().presentation?.references).toEqual([])
  })
})
