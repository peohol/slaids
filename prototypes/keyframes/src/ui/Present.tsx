/** «Vis»: hele presentasjonen i full skjerm, med den samme avspillingen og tegningen som forhåndsvisningen. */

import { useEffect, useMemo, useRef, useState } from 'react'
import { fitScale } from '../../../../src/domain/geometry'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../../../src/domain/constants'
import { useContainerBox } from '../../../../src/ui/slide/useFitScale'
import type { Playback, Position } from '../model/playback'
import { KeyframedSlide } from '../render/KeyframedSlide'
import type { SlidePainter } from '../render/painter'
import { NO_KEYFRAMES, usePrototype } from '../store'
import { createPlayer } from './player'

const NEXT = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'])
const PREVIOUS = new Set(['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'])

export function Present() {
  const doc = usePrototype((state) => state.doc)
  const set = usePrototype((state) => state.set)
  const root = useRef<HTMLDivElement>(null)
  const box = useContainerBox(root)
  const painter = useRef<SlidePainter | null>(null)
  const player = useRef<Playback | null>(null)
  const pages = useMemo(() => doc.deck.slides.map((slide) => ({ id: slide.id, slide, keyframes: doc.keyframes[slide.id] ?? NO_KEYFRAMES })), [doc])
  const [start] = useState<Position>(() => {
    const { slideId, index } = usePrototype.getState()
    return { slide: Math.max(0, pages.findIndex((page) => page.id === slideId)), keyframe: index }
  })
  const [position, setPosition] = useState(start)
  const page = pages[position.slide]

  useEffect(() => {
    const running = createPlayer({ painter, slides: () => pages, start, onPosition: setPosition })
    player.current = running
    return () => running.close()
  }, [pages, start])

  useEffect(() => {
    const element = root.current
    element?.focus()
    // Fullskjerm kan være avslått i nettleseren; da fyller visningen vinduet.
    void element?.requestFullscreen?.().catch(() => undefined)
    const onChange = (): void => {
      if (!document.fullscreenElement) set({ presenting: false })
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      if (document.fullscreenElement) void document.exitFullscreen()
    }
  }, [set])

  const scale = box.width > 0 ? fitScale(box.width, box.height) : 1
  return (
    <div
      ref={root}
      className="kf-present"
      tabIndex={-1}
      role="dialog"
      aria-label="Presentasjonen"
      data-testid="present"
      data-slide={position.slide + 1}
      data-step={position.keyframe}
      onClick={() => player.current?.next()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Escape') set({ presenting: false })
        else if (NEXT.has(event.key)) player.current?.next()
        else if (PREVIOUS.has(event.key)) player.current?.previous()
        else return
        event.preventDefault()
      }}
    >
      <div style={{ width: SLIDE_WIDTH * scale, height: SLIDE_HEIGHT * scale, overflow: 'hidden' }}>
        <div style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}>
          <KeyframedSlide key={page.id} slide={page.slide} keyframe={page.keyframes[position.keyframe]} painterRef={painter} animated driven />
        </div>
      </div>
    </div>
  )
}
