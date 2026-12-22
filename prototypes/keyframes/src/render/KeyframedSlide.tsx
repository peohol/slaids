/** En ferdig tegnet side med et nøkkelbilde lagt på: scenen, miniatyrene og «Vis» bruker alle denne. */

import { useCallback, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../../../src/domain/constants'
import { authoredPage } from '../../../../src/domain/pages'
import type { Slide } from '../../../../src/domain/types'
import { DeckPageView } from '../../../../src/ui/slide/DeckPageView'
import { useSlideGeometryOptions, useSlideRender } from '../../../../src/ui/slide/SlideRenderContext'
import { useMeshAnimation } from '../../../../src/ui/mesh/useMeshAnimation'
import type { Keyframe } from '../model/types'
import { SlidePainter } from './painter'

export function KeyframedSlide({
  slide,
  keyframe,
  painterRef,
  animated = false,
  driven = false,
  onPainted,
}: {
  slide: Slide
  keyframe: Keyframe | undefined
  painterRef?: RefObject<SlidePainter | null>
  /** Animerte bakgrunner går; miniatyrene viser stillbildet. */
  animated?: boolean
  /** En avspilling styrer tegningen etter at sliden er på plass. */
  driven?: boolean
  /** Etter hver tegning av en stående tilstand, også når en skrift er lastet. */
  onPainted?: () => void
}) {
  const { theme } = useSlideRender()
  const options = useSlideGeometryOptions()
  const rootRef = useRef<HTMLDivElement>(null)
  const painterNow = useRef<SlidePainter | null>(null)
  const page = useMemo(() => authoredPage(slide), [slide])
  useMeshAnimation(rootRef, animated)

  // Den ordinære tegningen må stå i DOM-en før noe legges på den.
  useLayoutEffect(() => {
    const painter = new SlidePainter(rootRef.current!, slide, theme, options)
    painterNow.current = painter
    if (painterRef) painterRef.current = painter
    return () => {
      painter.dispose()
      painterNow.current = null
      if (painterRef) painterRef.current = null
    }
  }, [slide, theme, options, painterRef])

  const latest = useRef({ keyframe, onPainted })
  useLayoutEffect(() => {
    latest.current = { keyframe, onPainted }
  })
  const paint = useCallback((): void => {
    const painter = painterNow.current
    if (!painter) return
    painter.paint(painter.resolve(latest.current.keyframe))
    latest.current.onPainted?.()
  }, [])
  useLayoutEffect(() => {
    paint()
    if (driven) return
    document.fonts.addEventListener('loadingdone', paint)
    return () => document.fonts.removeEventListener('loadingdone', paint)
  }, [slide, theme, options, driven, paint])
  useLayoutEffect(() => {
    if (!driven) paint()
  }, [keyframe, driven, paint])

  return (
    <div ref={rootRef} className="kf-slide" style={{ width: SLIDE_WIDTH, height: SLIDE_HEIGHT }}>
      <DeckPageView page={page} />
    </div>
  )
}

