/**
 * Scenen mens «Nøkkelbilder» er åpen (§ 24.2 J): sliden tegnet med den ekte
 * rendereren i det valgte nøkkelbildet, med valg og flytting rett på den.
 *
 * Tekst og soner kan ikke endres her. Tilstanden gis bare denne ene tegningen
 * av sliden; filmstripen og miniatyrene får den ikke. Redigering og
 * forhåndsvisning bruker den samme tegningen, så ingenting lastes på nytt når
 * en avspilling begynner eller slutter.
 */

import { memo, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { KeyframedSlide } from '../../../domain/keyframes/elements'
import { poseOf } from '../../../domain/keyframes/pose'
import { Icon } from '../../components/Icon'
import { OWNS_ITS_PRESS, isPressOnOwner } from '../../components/pressOwner'
import { DeckPageView } from '../../slide/DeckPageView'
import { PagePoseProvider, type PagePose } from '../../slide/SlideRenderContext'
import { StageSurface } from '../StageSurface'
import type { StageZoom } from '../stageView'
import { KeyframePlayer, type PlayerFrame } from './KeyframePlayer'
import { useKeyframeWorkspace, type KeyframePreview } from './keyframeWorkspaceStore'
import { keyframeName } from './labels'
import { StageMarks, type StagePress } from './StageMarks'
import { useKeyframeEditing, type KeyframeEditing } from './useKeyframeEditing'

/** Tastene som blar i avspillingen – de samme som i presentasjonsmodus. */
const NEXT_KEYS = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'])
const PREV_KEYS = new Set(['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'])

/** Avspillinger man blar i selv. De andre går av seg selv til de er ferdige. */
const isManual = (preview: KeyframePreview | null): boolean => preview === 'from-start' || preview === 'from-here'

interface KeyframesStageProps {
  /** Noe annet dekker scenen og eier tastene. */
  paused?: boolean
  zoom?: StageZoom
  onZoomChange?: (update: (current: StageZoom) => StageZoom) => void
}

export function KeyframesStage(props: KeyframesStageProps) {
  const editing = useKeyframeEditing()
  return editing && <Stage editing={editing} {...props} />
}

function Stage({ editing, paused = false, zoom, onZoomChange }: KeyframesStageProps & { editing: KeyframeEditing }) {
  const { slide, keyframes } = editing
  const audience = useKeyframeWorkspace((state) => state.audience)
  const setAudience = useKeyframeWorkspace((state) => state.setAudience)
  const select = useKeyframeWorkspace((state) => state.select)
  const stop = useKeyframeWorkspace((state) => state.stop)
  const preview = useKeyframeWorkspace((state) => state.preview)
  const run = useKeyframeWorkspace((state) => state.previewRun)
  const [reported, setReported] = useState<PlayerFrame | null>(null)
  const playing = preview !== null
  // Det forrige avspilling meldte, gjelder ikke når den er stoppet.
  useEffect(() => {
    if (!playing) setReported(null)
  }, [playing])
  const frame = playing ? reported : null
  const index = frame?.index ?? editing.index

  const rootRef = useRef<HTMLDivElement>(null)
  const pressRef = useRef<StagePress>(null)
  const badgeRef = useRef<HTMLDivElement>(null)

  const value = useMemo(
    (): PagePose => (frame && keyframes[frame.index] ? { pose: poseOf(slide, keyframes[frame.index]), motion: frame.plan } : { pose: editing.pose, motion: null }),
    [frame, slide, keyframes, editing.pose],
  )

  const next = (): void => {
    if (!frame || !isManual(preview)) return
    if (frame.finished) stop()
    else frame.command('next')
  }
  const previous = (): void => {
    if (isManual(preview)) frame?.command('prev')
  }

  // Avspillingen styres fra tastaturet som en presentasjon, men bare mens den pågår.
  useEffect(() => {
    if (!playing) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return
      // Som i presentasjonsmodus: Enter og mellomrom på en knapp er et trykk på den.
      if (isPressOnOwner(event)) return
      const action = event.key === 'Escape' ? () => stop(true) : NEXT_KEYS.has(event.key) ? next : PREV_KEYS.has(event.key) ? previous : null
      if (!action) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Merket får fokus når avspillingen begynner. Ellers står det på knappen som
  // startet den, og mellomrom ville startet den på nytt i stedet for å gå
  // videre. Knappen får fokus tilbake om det ellers ville gått tapt.
  useEffect(() => {
    if (!playing) return
    const starter = document.activeElement
    const badge = badgeRef.current
    badge?.focus({ preventScroll: true })
    return () => {
      const active = document.activeElement
      const lost = active === null || active === document.body || badge?.contains(active)
      if (lost && starter instanceof HTMLElement) starter.focus({ preventScroll: true })
    }
  }, [playing, run])

  const state = playing ? 'spilles av' : audience ? 'som publikum ser det' : null
  const badge = (
    <div ref={badgeRef} tabIndex={-1} className="steps-stage-badge" role="status" data-testid="keyframe-stage-badge" data-playing={playing ? '' : undefined}>
      <Icon name={playing ? 'play' : audience ? 'eye' : 'steps'} size={14} />
      <span>
        {keyframes.length === 0 ? 'Sliden slik den er, uten nøkkelbilder' : `${keyframeName(index)} av ${keyframes.length}`}
        {state && ` – ${state}`}
      </span>
      {!playing && audience && (
        <span className="steps-stage-badge__controls">
          <button type="button" className="btn btn--ghost btn--sm" data-testid="keyframe-audience-off" onClick={() => setAudience(false)}>
            Tilbake til redigering
          </button>
        </span>
      )}
      {playing && (
        <span className="steps-stage-badge__controls">
          {isManual(preview) && (
            <>
              <button type="button" className="btn btn--ghost btn--icon btn--sm" aria-label="Forrige nøkkelbilde" data-testid="keyframe-play-prev" onClick={previous}>
                <Icon name="chevron-left" size={14} />
              </button>
              <button type="button" className="btn btn--ghost btn--icon btn--sm" aria-label="Neste nøkkelbilde" data-testid="keyframe-play-next" onClick={next}>
                <Icon name="chevron-right" size={14} />
              </button>
            </>
          )}
          <button type="button" className="btn btn--ghost btn--sm" data-testid="keyframe-play-stop" onClick={() => stop(true)}>
            Stopp
          </button>
        </span>
      )}
    </div>
  )

  return (
    <>
      <StageSurface
        kind={slide.kind}
        zoom={zoom}
        onZoomChange={onZoomChange}
        keyframePreview={keyframes.length === 0 ? 0 : index + 1}
        badge={badge}
        canPan={() => !pressRef.current?.holdsElement()}
        onViewMoved={() => pressRef.current?.cancel()}
        onPointerDown={(event) => {
          // Fingeren holder noe på sliden: da er det ikke et sveip til neste slide.
          if (pressRef.current?.holdsElement()) event.stopPropagation()
        }}
        onClick={(event) => {
          const target = event.target as Element
          if (target.closest(OWNS_ITS_PRESS)) return
          if (playing) next()
          // Et trykk ved siden av sliden slipper det som er valgt.
          else if (!target.closest('.stage-slide')) select([])
        }}
      >
        {(scale) => (
          <>
            <KeyframedPage rootRef={rootRef} slide={slide} value={value} />
            {!playing && <StageMarks editing={editing} rootRef={rootRef} scale={scale} paused={paused} pressRef={pressRef} />}
          </>
        )}
      </StageSurface>
      {playing && <KeyframePlayer key={run} slide={slide} preview={preview} index={editing.index} onFrame={setReported} />}
    </>
  )
}

/** Sliden selv. Tegnes bare på nytt når den eller tilstanden endres, ikke når noe velges. */
const KeyframedPage = memo(function KeyframedPage({
  rootRef,
  slide,
  value,
}: {
  rootRef: RefObject<HTMLDivElement | null>
  slide: KeyframedSlide
  value: PagePose
}) {
  const page = useMemo(() => ({ kind: 'authored-slide' as const, id: slide.id, slide }), [slide])
  return (
    <div ref={rootRef} inert>
      <PagePoseProvider value={value}>
        <DeckPageView page={page} />
      </PagePoseProvider>
    </div>
  )
})
