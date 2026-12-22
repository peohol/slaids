/** Trinnflaten på en slide som har nøkkelbilder i stedet for presentasjonstrinn (§ 24.2 L). */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import type { Keyframe } from '../../../domain/keyframes/types'
import { createPresentation, createSlide } from '../../../domain/presentation'
import { useEditorStore } from '../../../state/store'
import { StepsWorkspace, StepsWorkspaceTools } from './StepsWorkspace'

let container: HTMLDivElement | null = null
let root: Root | null = null

function mount(keyframes?: Keyframe[]): HTMLDivElement {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const slide = { ...createSlide(), ...(keyframes ? { keyframes } : {}) }
  const base = createPresentation({ title: 'Nøkkelbilder' })
  useEditorStore.getState().setPresentation({ ...base, slides: [base.slides[0], slide] })
  useEditorStore.getState().selectSlide(slide.id)
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  act(() =>
    root!.render(
      <>
        <StepsWorkspaceTools />
        <StepsWorkspace presentation={useEditorStore.getState().presentation!} derivedPage={false} />
      </>,
    ),
  )
  return container
}

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
})

describe('trinnflaten', () => {
  it('sier at sliden har nøkkelbilder, og tilbyr verken nye trinn eller avspilling av dem', () => {
    const surface = mount([{ id: 'k1' }])
    expect(surface.textContent).toContain('nøkkelbilder i stedet for presentasjonstrinn')
    for (const id of ['steps-add', 'steps-row', 'steps-play']) expect(surface.querySelector(`[data-testid="${id}"]`)).toBeNull()
  })

  it('er som før uten nøkkelbilder', () => {
    const surface = mount()
    for (const id of ['steps-add', 'steps-row', 'steps-play']) expect(surface.querySelector(`[data-testid="${id}"]`)).not.toBeNull()
  })
})
