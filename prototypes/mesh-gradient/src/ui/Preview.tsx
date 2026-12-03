/**
 * Forhåndsvisningen: lerretet med gradienten, rutenettet oppå, og
 * avspillingsløkken for animasjon.
 *
 * Løkken går bare når animasjonen spilles av og siden er synlig. Ellers
 * tegnes gradienten bare når noe er endret.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { advancePlayback, animatedFrame, PLAYBACK_START, playbackClock, staticFrame, type MeshFrame, type PlaybackState } from '../../../../src/domain/mesh'
import { createCanvasRenderer, type CanvasRenderer } from '../../../../src/ui/mesh'
import { live } from './live'
import { GRIP_MARGIN } from '../../../../src/ui/mesh/handleGrip'
import { Overlay } from './Overlay'
import { ASPECTS, useCurrentDocument, useStore } from './store'

/** Øvre grense for antall piksler i lerretet (fullskjerm på 4K med høy pikseltetthet). */
const MAX_CANVAS_PIXELS = 3840 * 2160
/** Et bilde som tar lenger enn dette (fanen var skjult, maskinen hang), teller ikke som tid. */
const MAX_STEP_SECONDS = 0.1

function useElementSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ width: Math.floor(width), height: Math.floor(height) })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}

export function Preview() {
  const doc = useCurrentDocument()
  const mode = useStore((s) => s.mode)
  const playing = useStore((s) => s.playing)
  const aspect = useStore((s) => s.aspect)
  const clockEpoch = useStore((s) => s.clockEpoch)
  const setPlaying = useStore((s) => s.setPlaying)

  const areaRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<CanvasRenderer | null>(null)
  const playbackRef = useRef<PlaybackState>(PLAYBACK_START)
  const docRef = useRef(doc)
  const [frame, setFrame] = useState<MeshFrame | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [rendererKind, setRendererKind] = useState<CanvasRenderer['kind'] | null>(null)
  // Ved overgang til programvaretegning etter en WebGL-feil trengs et nytt lerret (ny `key`).
  const [softwareOnly, setSoftwareOnly] = useState(false)

  const area = useElementSize(areaRef)
  // I fullskjerm fyller flaten hele skjermen; da måles den selv.
  const fullscreenSize = useElementSize(stageRef)
  const ratio = ASPECTS.find((a) => a.id === aspect)?.ratio ?? null
  const stage = (() => {
    if (fullscreen) return fullscreenSize
    if (ratio === null) return area
    const width = Math.min(area.width, area.height * ratio)
    return { width: Math.floor(width), height: Math.floor(width / ratio) }
  })()

  // Tegner bildet som hører til gradienten og klokken nå.
  const draw = useCallback(() => {
    const current = docRef.current
    const next = current.animation
      ? animatedFrame(current.mesh, current.animation, playbackClock(playbackRef.current, current.animation))
      : staticFrame(current.mesh)
    rendererRef.current?.render(next)
    live.frame = next
    setFrame(next)
  }, [])

  // Lerretet og tegneren.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const make = () => {
      const renderer = createCanvasRenderer(canvas, { software: softwareOnly })
      rendererRef.current = renderer
      if (renderer) {
        setRendererKind(renderer.kind)
        useStore.getState().setGamut(renderer.gamut)
      } else if (!softwareOnly) {
        setSoftwareOnly(true)
      } else {
        console.warn('Lerretet kan ikke tegnes på.')
      }
    }
    make()
    if (!rendererRef.current) return
    const lost = (event: Event) => event.preventDefault()
    // Den gjenopprettede konteksten skal brukes videre, så den gamle tegneren gir den ikke fra seg.
    const restored = () => {
      rendererRef.current?.dispose(false)
      make()
      draw()
    }
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
      // Konteksten gis ikke fra seg: lerretet kan brukes igjen straks (React
      // kjører effekter to ganger i utviklingsmodus). Den frigjøres med lerretet.
      rendererRef.current?.dispose(false)
      rendererRef.current = null
    }
  }, [draw, softwareOnly])

  // Pikselstørrelse: CSS-størrelse × pikseltetthet, innenfor grensen.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || stage.width === 0 || stage.height === 0) return
    const dpr = window.devicePixelRatio || 1
    const scale = Math.min(dpr, Math.sqrt(MAX_CANVAS_PIXELS / (stage.width * stage.height)))
    canvas.width = Math.round(stage.width * scale)
    canvas.height = Math.round(stage.height * scale)
    draw()
  }, [stage.width, stage.height, draw, softwareOnly])

  // Ny gradient eller nytt seed: klokken starter på nytt.
  useEffect(() => {
    playbackRef.current = PLAYBACK_START
    live.time = 0
  }, [clockEpoch])

  // Hver endring tegnes med en gang (også under avspilling, så en pause ikke trengs).
  useEffect(() => {
    docRef.current = doc
    draw()
  }, [doc, mode, clockEpoch, draw])

  // Avspillingsløkken.
  const animating = mode === 'animated' && playing
  useEffect(() => {
    if (!animating) return
    let handle = 0
    let last: number | null = null
    const tick = (now: number) => {
      const animation = docRef.current.animation
      if (last !== null && animation) {
        const dt = Math.min(MAX_STEP_SECONDS, (now - last) / 1000)
        playbackRef.current = advancePlayback(playbackRef.current, animation, dt)
        live.time = playbackRef.current.time
      }
      last = now
      draw()
      handle = requestAnimationFrame(tick)
    }
    const start = () => {
      if (document.visibilityState !== 'visible' || handle) return
      last = null
      handle = requestAnimationFrame(tick)
    }
    const stop = () => {
      cancelAnimationFrame(handle)
      handle = 0
    }
    const visibility = () => (document.visibilityState === 'visible' ? start() : stop())
    document.addEventListener('visibilitychange', visibility)
    start()
    return () => {
      stop()
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [animating, draw])

  // Fullskjerm.
  useEffect(() => {
    live.enterFullscreen = () => {
      void stageRef.current?.requestFullscreen?.().catch(() => {})
    }
    const change = () => setFullscreen(document.fullscreenElement === stageRef.current)
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])

  // Mellomrom spiller av og pauser i animert modus.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || mode !== 'animated') return
      const target = event.target as HTMLElement
      if (target.closest('input, textarea, select, button')) return
      event.preventDefault()
      setPlaying(!useStore.getState().playing)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [mode, setPlaying])

  return (
    <div className="preview-area" ref={areaRef} style={{ '--ratio': ratio ?? 16 / 9, '--grip-margin': `${GRIP_MARGIN}px` } as React.CSSProperties}>
      <div
        className={`stage${fullscreen ? ' is-fullscreen' : ''}`}
        ref={stageRef}
        style={fullscreen ? undefined : { width: stage.width, height: stage.height }}
      >
        <canvas key={softwareOnly ? 'software' : 'webgl'} ref={canvasRef} className="stage-canvas" aria-label="Forhåndsvisning av gradienten" />
        {!fullscreen && frame && stage.width > 0 && (
          <Overlay frame={frame} width={stage.width} height={stage.height} />
        )}
        {fullscreen && (
          <button className="fullscreen-exit" type="button" onClick={() => void document.exitFullscreen()}>
            Avslutt fullskjerm (Esc)
          </button>
        )}
        {rendererKind === 'software' && !fullscreen && (
          <p className="stage-note">WebGL 2 mangler – viser en enklere tegning.</p>
        )}
      </div>
    </div>
  )
}
