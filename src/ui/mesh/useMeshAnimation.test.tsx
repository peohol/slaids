import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchMeshAnimation } from './meshAnimator'
import { useMeshAnimation } from './useMeshAnimation'

/** Scenen meldes til animatoren mens den vises, og bare når den er slått på. */

vi.mock('./meshAnimator', () => ({ watchMeshAnimation: vi.fn(() => () => {}) }))
const watch = vi.mocked(watchMeshAnimation)

function Stage({ enabled = true }: { enabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useMeshAnimation(ref, enabled)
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
})

describe('useMeshAnimation', () => {
  it('watches the stage while it is shown, and stops when it goes', () => {
    const stop = vi.fn()
    watch.mockReturnValueOnce(stop)
    act(() => root!.render(<Stage />))
    expect(watch).toHaveBeenCalledTimes(1)
    expect(watch.mock.calls[0][0]).toBeInstanceOf(HTMLDivElement)
    act(() => root!.render(<Stage enabled={false} />))
    expect(stop).toHaveBeenCalledTimes(1)
    expect(watch).toHaveBeenCalledTimes(1)
  })
})
