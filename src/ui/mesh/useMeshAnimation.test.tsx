import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableMeshFillsTrial } from '../../domain/fill'
import { watchMeshAnimation } from './meshAnimator'
import { useMeshAnimation } from './useMeshAnimation'

/**
 * Animatoren lages bare når mesh-gradienter kan finnes: i vanlig produksjon,
 * der de er sperret, observeres ingenting.
 */

vi.mock('./meshAnimator', () => ({ watchMeshAnimation: vi.fn(() => () => {}) }))
const watch = vi.mocked(watchMeshAnimation)

function Stage() {
  const ref = useRef<HTMLDivElement>(null)
  useMeshAnimation(ref)
  return <div ref={ref} />
}

let root: Root | null = null

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  watch.mockClear()
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  enableMeshFillsTrial(false)
})

describe('useMeshAnimation', () => {
  it('watches nothing while mesh gradients are switched off', () => {
    enableMeshFillsTrial(false)
    act(() => root!.render(<Stage />))
    expect(watch).not.toHaveBeenCalled()
  })

  it('watches the stage in the trial', () => {
    enableMeshFillsTrial(true)
    act(() => root!.render(<Stage />))
    expect(watch).toHaveBeenCalledTimes(1)
  })
})
