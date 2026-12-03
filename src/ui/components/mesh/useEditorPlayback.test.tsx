import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultAnimation, type AnimationSettings } from '../../../domain/mesh/model'
import { useEditorPlayback, type EditorPlayback } from './useEditorPlayback'

/**
 * Editorens avspilling: klokkene integreres med hastigheten som gjelder, så en
 * endret hastighet midt i avspillingen ikke får bildet til å hoppe.
 */

let frames: FrameRequestCallback[] = []
let now = 0
let root: Root | null = null
let seen: EditorPlayback | null = null
const report = (playback: EditorPlayback) => {
  seen = playback
}

function Probe({ animation, onRender }: { animation: AnimationSettings | null; onRender: (playback: EditorPlayback) => void }) {
  const playback = useEditorPlayback(animation)
  useEffect(() => onRender(playback))
  return null
}

const latest = () => seen!

function render(animation: AnimationSettings | null): void {
  act(() => root!.render(<Probe animation={animation} onRender={report} />))
}

/** Kjør `count` bilder på 50 ms. */
function run(count: number): void {
  for (let i = 0; i < count; i++) {
    now += 50
    act(() => frames.splice(0).forEach((callback) => callback(now)))
  }
}

const withSpeed = (speed: number): AnimationSettings => {
  const base = defaultAnimation(3)
  return { ...base, motion: { ...base.motion, speed }, color: { ...base.color, speed }, loop: { ...base.loop, enabled: false } }
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  frames = []
  now = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
  vi.stubGlobal('cancelAnimationFrame', () => void frames.splice(0))
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  vi.unstubAllGlobals()
})

describe('useEditorPlayback', () => {
  it('advances the clocks with the speed that applies, without a jump when it changes', () => {
    render(withSpeed(1))
    run(21)
    expect(latest().time).toBeCloseTo(1, 5)
    expect(latest().clock.motion).toBeCloseTo(1, 5)

    // Fire ganger så raskt: klokken fortsetter der den var, og går raskere derfra.
    render(withSpeed(4))
    expect(latest().clock.motion).toBeCloseTo(1, 5)
    run(20)
    expect(latest().clock.motion).toBeCloseTo(5, 5)
    expect(latest().time).toBeCloseTo(2, 5)
  })

  it('stands still on pause, starts over, and gives the still for a static gradient', () => {
    render(withSpeed(1))
    run(11)
    act(() => latest().setPlaying(false))
    const paused = latest().clock
    run(10)
    expect(latest().clock).toEqual(paused)
    act(() => latest().restart())
    expect(latest().clock).toEqual({ motion: 0, color: 0 })
    render(null)
    expect(latest().time).toBe(0)
    expect(latest().clock).toEqual({ motion: 0, color: 0 })
  })
})
