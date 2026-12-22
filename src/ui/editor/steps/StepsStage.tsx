/**
 * Scenen mens arbeidsflaten «Presentasjonstrinn» er åpen på en innholdsslide
 * (§ 24.1 I): sliden tegnet med den ekte rendereren i tilstanden på valgt rad,
 * med mål som kan markeres direkte på den.
 *
 * - Tilstanden gis rendereren gjennom `PagePoseProvider` rundt bare denne
 *   sliden, akkurat som i presentasjonsmodus; filmstripen og miniatyrene får
 *   den aldri. Ingen egen tegning av sliden, og ingen endring av
 *   geometrien: sonene står der de alltid står.
 * - Skjulte elementer tegnes ikke, men får et svakt stiplet omriss over seg så
 *   de kan velges – med mindre «Som publikum» er trykket inn.
 * - Et merke i hjørnet sier at dette er en forhåndsvisning og av hvilket trinn;
 *   tekstredigering er av så lenge scenen vises.
 * - «Spill av» går gjennom trinnene med animasjon: piltastene, mellomrom,
 *   PageUp/PageDown og knappene på merket blar, Escape stopper. Raske trykk
 *   setter bare nytt mål; rendereren animerer fra der den står.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react'
import { computeSlideGeometry } from '../../../domain/geometry'
import { collectLeaves } from '../../../domain/layout'
import { eligibleElements, elementLabel, stepCount, stepStateAt } from '../../../domain/presentationSteps'
import { motionPlan } from '../../../domain/keyframes/motion'
import { slidePoseAt } from '../../../domain/keyframes/pose'
import type { ContentSlide, Rect } from '../../../domain/types'
import { Icon } from '../../components/Icon'
import { isPressOnOwner } from '../../components/pressOwner'
import { SlideProgressBar } from '../../slide/SlideProgressBar'
import { PagePoseProvider, useSlideGeometryOptions, type PagePose } from '../../slide/SlideRenderContext'
import { SlideView, absoluteStyle } from '../../slide/SlideView'
import { StageSurface } from '../StageSurface'
import type { StageZoom } from '../stageView'
import { isGroupTarget } from './stepTargets'
import { STEPS_PLAY_ATTRIBUTE, useStepsWorkspace } from './stepsWorkspaceStore'

/** Tastene som blar i avspillingen – de samme som i presentasjonsmodus. */
const NEXT_KEYS = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'])
const PREV_KEYS = new Set(['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'])

export function StepsStage({
  slide,
  zoom,
  onZoomChange,
}: {
  slide: ContentSlide
  zoom?: StageZoom
  onZoomChange?: (update: (current: StageZoom) => StageZoom) => void
}) {
  const options = useSlideGeometryOptions()
  const count = stepCount(slide)
  const rawRow = useStepsWorkspace((state) => state.row)
  const row = Math.min(rawRow, count)
  const targets = useStepsWorkspace((state) => state.targets)
  const audience = useStepsWorkspace((state) => state.audience)
  const playing = useStepsWorkspace((state) => state.playing) && count > 0
  const multi = useStepsWorkspace((state) => state.multi)
  const selectRow = useStepsWorkspace((state) => state.selectRow)
  const setPlaying = useStepsWorkspace((state) => state.setPlaying)
  const setTargets = useStepsWorkspace((state) => state.setTargets)
  const toggleTarget = useStepsWorkspace((state) => state.toggleTarget)
  const clearTargets = useStepsWorkspace((state) => state.clearTargets)

  // Animasjon bare mellom nabotrinn under avspilling; ellers vises raden som den er.
  const from = Math.min(useStepsWorkspace((state) => state.from), count)
  const value = useMemo((): PagePose | null => {
    const pose = slidePoseAt(slide, row)
    return pose && { pose, motion: playing ? motionPlan(slide, from, row) : null }
  }, [playing, slide, from, row])

  const state = useMemo(() => stepStateAt(slide, row), [slide, row])
  const geometry = computeSlideGeometry(slide, options)
  const eligible = new Set(eligibleElements(slide))
  const leaves = collectLeaves(slide.root).filter((leaf) => leaf.content && eligible.has(leaf.content.id))
  const markedGroups = targets.filter((target) => isGroupTarget(slide, target))

  const badgeRef = useRef<HTMLDivElement>(null)
  /**
   * Om fokus stod på en knapp i merket da avspillingen ble stoppet. Bare da
   * går fokus til «Spill av» – knappene forsvinner med avspillingen. Stoppes
   * den mens fokus står et annet sted (siden, flaten), blir fokus der.
   */
  const returnFocusToPlay = useRef(false)
  const stopPlaying = useCallback((): void => {
    const badge = badgeRef.current
    const active = document.activeElement
    returnFocusToPlay.current = badge !== null && active !== badge && active !== null && badge.contains(active)
    setPlaying(false)
  }, [setPlaying])

  // Avspillingen styres fra tastaturet som en presentasjon, men bare mens den pågår.
  useEffect(() => {
    if (!playing) return
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) return
      // Som i presentasjonsmodus: Enter og mellomrom på en knapp er et trykk på den.
      if (isPressOnOwner(event)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        stopPlaying()
        return
      }
      const current = useStepsWorkspace.getState().row
      if (NEXT_KEYS.has(event.key)) {
        event.preventDefault()
        if (current < count) selectRow(current + 1)
      } else if (PREV_KEYS.has(event.key)) {
        event.preventDefault()
        if (current > 0) selectRow(current - 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [playing, count, selectRow, setPlaying, stopPlaying])

  // En slide uten trinn har ingenting å spille av: avspillingen stopper.
  const storedPlaying = useStepsWorkspace((state) => state.playing)
  useEffect(() => {
    if (storedPlaying && count === 0) setPlaying(false)
  }, [storedPlaying, count, setPlaying])

  const mark = (target: string, add: boolean): void => {
    if (add || multi) toggleTarget(target)
    else if (targets.length === 1 && targets[0] === target) clearTargets()
    else setTargets([target])
  }

  // Når avspillingen starter, får merket på scenen fokus. Ellers står fokus på
  // knappen som startet den, og mellomrom ville trykke den (stoppe) i stedet
  // for å gå til neste trinn. Merket er ingen knapp, så tastene blar.
  useEffect(() => {
    if (playing) badgeRef.current?.focus({ preventScroll: true })
  }, [playing])
  // Fokus går aldri tapt: blir en knapp på merket deaktivert (første eller
  // siste trinn), tar merket fokus; forsvinner knappene fordi avspillingen
  // stoppes mens fokus stod på en av dem, går fokus tilbake til «Spill av».
  const wasPlaying = useRef(playing)
  useEffect(() => {
    const stopped = wasPlaying.current && !playing
    wasPlaying.current = playing
    if (!playing && !stopped) return
    const returnFocus = returnFocusToPlay.current
    returnFocusToPlay.current = false
    const active = document.activeElement
    const badge = badgeRef.current
    const lost = active === null || active === document.body || (active instanceof HTMLButtonElement && active.disabled)
    if (!lost) return
    if (playing) {
      if (active !== badge) badge?.focus({ preventScroll: true })
    } else if (returnFocus) {
      document.querySelector<HTMLElement>(`[${STEPS_PLAY_ATTRIBUTE}]`)?.focus({ preventScroll: true })
    }
  }, [playing, row])

  const badge = (
    <div
      ref={badgeRef}
      tabIndex={-1}
      className="steps-stage-badge"
      data-testid="steps-stage-badge"
      data-playing={playing ? '' : undefined}
      role="status"
    >
      <Icon name="steps" size={14} />
      <span>
        {count === 0
          ? 'Presentasjonstrinn – marker kort og bilder på sliden'
          : `${row === 0 ? 'Utgangstilstand' : `Trinn ${row} av ${count}`} – ${playing ? 'avspilling' : 'forhåndsvisning'}`}
      </span>
      {playing && (
        <span className="steps-stage-badge__controls">
          <button
            type="button"
            className="btn btn--ghost btn--icon btn--sm"
            aria-label="Forrige trinn"
            disabled={row === 0}
            data-testid="steps-play-prev"
            onClick={() => selectRow(row - 1)}
          >
            <Icon name="chevron-left" size={16} />
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--icon btn--sm"
            aria-label="Neste trinn"
            disabled={row === count}
            data-testid="steps-play-next"
            onClick={() => selectRow(row + 1)}
          >
            <Icon name="chevron-right" size={16} />
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--icon btn--sm"
            aria-label="Stopp avspillingen"
            data-testid="steps-play-stop"
            onClick={stopPlaying}
          >
            <Icon name="close" size={14} />
          </button>
        </span>
      )}
    </div>
  )

  return (
    <StageSurface
      zoom={zoom}
      onZoomChange={onZoomChange}
      stepPreview={count > 0 ? row : undefined}
      badge={badge}
      onClick={(event) => {
        if (playing) {
          // Et klikk på sliden under avspilling er «neste», som i presentasjonsmodus.
          if (!(event.target as Element).closest('button') && row < count) selectRow(row + 1)
          return
        }
        if (!(event.target as Element).closest('.steps-target, .steps-stage-badge')) clearTargets()
      }}
    >
      {() => (
        <PagePoseProvider value={value}>
          <SlideView slide={slide} className="slide--steps">
            <SlideProgressBar pageId={slide.id} />
            {!playing && (
              <div className="steps-targets" data-audience={audience ? '' : undefined}>
                {leaves.map((leaf) => {
                  const id = leaf.content!.id
                  const rect = geometry.rects.get(leaf.id)
                  if (!rect) return null
                  const element = state.get(id)
                  const hidden = element ? !element.visible : false
                  const label = elementLabel(slide, id)
                  return (
                    <button
                      key={leaf.id}
                      type="button"
                      className="steps-target"
                      style={absoluteStyle(rect)}
                      aria-pressed={targets.includes(id)}
                      aria-label={hidden ? `${label}, skjult i dette trinnet` : label}
                      title={label}
                      data-hidden={hidden ? '' : undefined}
                      data-testid="steps-target"
                      data-target={id}
                      onClick={(event) => {
                        event.stopPropagation()
                        mark(id, event.shiftKey || event.metaKey || event.ctrlKey)
                      }}
                    >
                      {hidden && !audience && <span className="steps-target__tag">Skjult</span>}
                    </button>
                  )
                })}
                {markedGroups.map((group) => {
                  const rect = geometry.rects.get(group)
                  return rect ? <GroupOutline key={group} rect={rect} label={elementLabel(slide, group)} /> : null
                })}
              </div>
            )}
          </SlideView>
        </PagePoseProvider>
      )}
    </StageSurface>
  )
}

/** Hvor langt utenfor delingen gruppens ramme står, i slidens enheter. */
const GROUP_PAD = 10

/** En markert gruppe: én ramme rundt hele delingen, med navnet. */
function GroupOutline({ rect, label }: { rect: Rect; label: string }) {
  return (
    <div
      className="steps-group-outline"
      style={absoluteStyle({ x: rect.x - GROUP_PAD, y: rect.y - GROUP_PAD, width: rect.width + 2 * GROUP_PAD, height: rect.height + 2 * GROUP_PAD })}
      aria-hidden="true"
    >
      <span className="steps-group-outline__label">{label}</span>
    </div>
  )
}
