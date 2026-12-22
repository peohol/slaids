/**
 * Scenen: sliden i nøkkelbildet som redigeres, med valg og flytting rett på
 * den. Foldet sammen viser den sliden som vanlig, uten markeringer.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { fitScale } from '../../../../src/domain/geometry'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../../../src/domain/constants'
import { Icon } from '../../../../src/ui/components/Icon'
import { useContainerBox } from '../../../../src/ui/slide/useFitScale'
import type { Rect } from '../../../../src/domain/types'
import { createAxisLockedDrag, type Axis } from '../model/axisLock'
import { elementsOf, movableOf, outermost } from '../model/elements'
import { outerOffset, type Visuals } from '../model/geometry'
import { setProperty, shownOpacity, stateOf } from '../model/keyframes'
import type { Playback } from '../model/playback'
import { createMagnet, type Magnet, type SnapPoints } from '../model/snap'
import type { ElementState } from '../model/types'
import { KeyframedSlide } from '../render/KeyframedSlide'
import type { SlidePainter } from '../render/painter'
import { framesOf, slideOf, usePrototype } from '../store'
import { levelsAt, nextSelection, type Frames, type Point } from './hit'
import { keyframeName } from './labels'
import { Overlay, type DragView, type MiddleLine } from './Overlay'
import { createPlayer } from './player'

/** Under dette er et trykk et trykk, i skjermpiksler. */
const DRAG_THRESHOLD = 4
/** Så nær en midtlinje fester et drag seg, i skjermpiksler. */
const SNAP = 10

interface Drag {
  start: Point
  /** Nivåene under pekeren da den ble trykket ned. */
  levels: string[]
  additive: boolean
  ids: string[]
  from: Map<string, { state: ElementState; x: number; y: number; snaps: SnapPoints | null }>
  lock: ReturnType<typeof createAxisLockedDrag>
  magnets: Record<Axis, Magnet>
  last: Point
  moved: boolean
  result: Map<string, ElementState>
}

export function Stage({ playerRef }: { playerRef: React.RefObject<Playback | null> }) {
  const slide = usePrototype(slideOf)
  const frames = usePrototype(framesOf)
  const index = usePrototype((state) => state.index)
  const open = usePrototype((state) => state.open)
  const audience = usePrototype((state) => state.audience)
  const preview = usePrototype((state) => state.preview)
  const previewIndex = usePrototype((state) => state.previewIndex)
  const selection = usePrototype((state) => state.selection)

  const viewport = useRef<HTMLDivElement>(null)
  const box = useContainerBox(viewport)
  const scale = box.width > 0 ? fitScale(box.width, box.height) : 0.5
  const painter = useRef<SlidePainter | null>(null)
  const scaler = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const tree = useMemo(() => elementsOf(slide), [slide])
  const [{ rects, homes }, setFrames] = useState<{ rects: Frames; homes: Frames }>({ rects: new Map(), homes: new Map() })
  const [hover, setHover] = useState<string | null>(null)
  const pointed = usePrototype((state) => state.pointed)
  const [view, setView] = useState<DragView | null>(null)

  const editing = open && !preview
  const marks = editing && !audience
  const keyframe = open ? frames[index] : undefined

  const measure = useCallback((): void => {
    const current = painter.current
    if (!current) return
    const all = (frame: (id: string) => Rect | null): Frames =>
      new Map([...current.tree.keys()].flatMap((id) => {
        const rect = frame(id)
        return rect ? [[id, rect] as const] : []
      }))
    setFrames({ rects: all((id) => current.frame(id)), homes: all((id) => current.ordinaryFrame(id)) })
  }, [])
  // Rammene måles i skjermpiksler, så en ny skala gir nye mål.
  useEffect(measure, [measure, scale])

  useEffect(() => {
    if (!preview) return
    const { selectKeyframe, stopPreview } = usePrototype.getState()
    const stopAt = (position: number) => () => {
      stopPreview()
      selectKeyframe(position)
    }
    const returnTo = usePrototype.getState().index
    const player = createPlayer({
      painter,
      slides: () => [{ id: slide.id, keyframes: frames }],
      start: { slide: 0, keyframe: preview.from },
      unattended: preview.mode === 'unattended',
      once: preview.mode === 'transition',
      onPosition: ({ keyframe: at }) => usePrototype.getState().set({ previewIndex: at }),
      onEnded: stopAt(returnTo),
    })
    playerRef.current = player
    return () => {
      player.close()
      playerRef.current = null
    }
  }, [preview, slide, frames, playerRef])

  const toSlide = (event: { clientX: number; clientY: number }): Point => {
    const origin = scaler.current!.getBoundingClientRect()
    return { x: (event.clientX - origin.left) / scale, y: (event.clientY - origin.top) / scale }
  }
  const shown = (id: string): boolean => shownOpacity(keyframe, tree, id) > 0
  const levels = (event: { clientX: number; clientY: number }): string[] => levelsAt(tree, rects, shown, toSlide(event))

  const beginDrag = (current: Drag): void => {
    const { select, selection: chosen } = usePrototype.getState()
    // Treffer trykket noe som alt er valgt, flyttes hele utvalget; ellers velges objektet under pekeren.
    const within = chosen.some((id) => current.levels.includes(id) || inside(rects.get(id), current.start))
    const ids = within ? chosen : current.levels.slice(0, 1)
    if (!within) select(current.additive ? [...chosen, ...ids] : ids)
    current.ids = outermost(tree, [...new Set(ids.map((id) => movableOf(tree, id)).filter((id) => id !== null))])
    const visuals = painter.current!.visuals
    for (const id of current.ids) {
      const { x = 0, y = 0 } = visuals.get(id) ?? {}
      current.from.set(id, { state: stateOf(keyframe, id), x, y, snaps: painter.current!.snapPoints(id) })
    }
  }

  const paintDrag = (current: Drag, axis: Axis | null): void => {
    const canvas = painter.current
    const lead = current.ids[0]
    if (!canvas || !lead) return
    // Hele utvalget flyttes like langt, og fester seg når et av elementene er på midten.
    const travel = (along: Axis): number =>
      current.magnets[along].pull(current.lock[along], [...current.from.values()].flatMap((from) => from.snaps?.[along].map((point) => point - from[along]) ?? []), SNAP / scale)
    const dx = travel('x')
    const dy = travel('y')
    let draft = keyframe ?? { id: '', states: {}, start: 'click' as const, wait: 0, duration: 0, easing: 'linear' as const }
    current.result.clear()
    for (const [id, { state, x, y }] of current.from) {
      const keeps = state.edge && (state.edge === 'left' || state.edge === 'right' ? dx === 0 : dy === 0)
      const next = { x: Math.round(x + dx), y: Math.round(y + dy), edge: keeps ? state.edge : undefined }
      current.result.set(id, next)
      draft = setProperty(draft, id, 'offset', next)
    }
    const visuals: Visuals = canvas.resolve(draft)
    canvas.paint(visuals, false)
    for (const id of current.ids) {
      const visual = visuals.get(id)
      if (visual) current.result.set(id, { ...current.result.get(id), x: Math.round(visual.x), y: Math.round(visual.y) })
    }
    measure()
    const visual = visuals.get(lead)!
    const middles = current.ids.flatMap((id): MiddleLine[] => {
      const snaps = current.from.get(id)!.snaps
      const at = visuals.get(id)
      if (!snaps || !at) return []
      const outer = outerOffset(tree, visuals, id)
      const zone = { ...snaps.zone, x: snaps.zone.x + outer.x, y: snaps.zone.y + outer.y }
      return (['x', 'y'] as const).filter((along) => snaps[along].includes(Math.round(at[along]))).map((along) => ({ id, along, zone }))
    })
    setView({ id: lead, x: Math.round(visual.x), y: Math.round(visual.y), axis, middles })
  }

  const cancelDrag = useCallback((): void => {
    if (!drag.current) return
    const moved = drag.current.moved
    drag.current = null
    setView(null)
    if (moved && painter.current) painter.current.paint(painter.current.resolve(keyframe))
    measure()
  }, [keyframe, measure])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || !drag.current) return
      event.stopImmediatePropagation()
      cancelDrag()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [cancelDrag])

  const onPointerDown = (event: ReactPointerEvent): void => {
    if (!editing || event.button !== 0 || (event.target as Element).closest('button')) return
    const start = toSlide(event)
    drag.current = {
      start,
      levels: levels(event),
      additive: event.shiftKey,
      ids: [],
      from: new Map(),
      lock: createAxisLockedDrag(),
      magnets: { x: createMagnet(DRAG_THRESHOLD / scale), y: createMagnet(DRAG_THRESHOLD / scale) },
      last: { x: event.clientX, y: event.clientY },
      moved: false,
      result: new Map(),
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  const onPointerMove = (event: ReactPointerEvent): void => {
    const current = drag.current
    if (!current) {
      const under = marks ? levels(event) : []
      const next = under.length === 0 ? null : nextSelection(under, selection.length === 1 ? selection[0] : null)
      setHover((previous) => (previous === next ? previous : next))
      return
    }
    const here = { x: event.clientX, y: event.clientY }
    if (!current.moved) {
      if (Math.hypot(here.x - current.last.x, here.y - current.last.y) < DRAG_THRESHOLD) return
      current.moved = true
      setHover(null)
      beginDrag(current)
    }
    // Flere pekerpunkter kan være slått sammen; retningen leses av alle.
    const points = event.nativeEvent.getCoalescedEvents?.() ?? []
    for (const point of points.length > 0 ? points : [event.nativeEvent]) {
      current.lock.move((point.clientX - current.last.x) / scale, (point.clientY - current.last.y) / scale, event.shiftKey, point.timeStamp)
      current.last = { x: point.clientX, y: point.clientY }
    }
    paintDrag(current, event.shiftKey ? current.lock.axis : null)
  }

  const onPointerUp = (): void => {
    const current = drag.current
    if (!current) return
    drag.current = null
    setView(null)
    const { select, toggle, setValues, selection: chosen } = usePrototype.getState()
    if (current.moved) {
      if (current.result.size > 0) setValues('offset', current.result)
      return
    }
    const alone = chosen.length === 1 ? chosen[0] : null
    if (current.additive) {
      if (current.levels.length > 0) toggle(current.levels.findLast((id) => chosen.includes(id)) ?? current.levels[0])
      return
    }
    const next = nextSelection(current.levels, alone)
    select(next ? [next] : [])
  }

  return (
    <div ref={viewport} className="stage-viewport kf-stage" data-step-preview={open || undefined} data-keyframe-preview={open ? index + 1 : undefined}>
      <div
        ref={scaler}
        className="stage-scaler"
        data-testid="stage"
        style={{ width: SLIDE_WIDTH * scale, height: SLIDE_HEIGHT * scale }}
        data-editing={editing || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={cancelDrag}
        onPointerLeave={() => setHover(null)}
      >
        <div className="stage-slide" inert style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}>
          <KeyframedSlide
            key={slide.id}
            slide={slide}
            keyframe={preview ? frames[preview.from] : keyframe}
            painterRef={painter}
            animated
            driven={preview !== null}
            onPainted={measure}
          />
        </div>
        {marks && (
          <Overlay
            tree={tree}
            rects={rects}
            homes={homes}
            scale={scale}
            shown={shown}
            selection={selection}
            hover={view ? null : (pointed ?? hover)}
            drag={view}
          />
        )}
      </div>
      <StageBadge count={frames.length} index={preview ? previewIndex : index} playerRef={playerRef} />
    </div>
  )
}

const inside = (rect: Rect | undefined, point: Point): boolean =>
  rect !== undefined && point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height

function StageBadge({ count, index, playerRef }: { count: number; index: number; playerRef: React.RefObject<Playback | null> }) {
  const open = usePrototype((state) => state.open)
  const preview = usePrototype((state) => state.preview)
  const audience = usePrototype((state) => state.audience)
  const set = usePrototype((state) => state.set)
  if (!open) return null
  const manual = preview?.mode === 'sequence'
  const what = preview ? 'spilles av' : audience ? 'som publikum ser det' : null
  return (
    <div className="steps-stage-badge" role="status" data-testid="stage-badge">
      <Icon name={preview ? 'play' : audience ? 'eye' : 'steps'} size={14} />
      <span>
        {count === 0 ? 'Sliden slik den er, uten nøkkelbilder' : `${keyframeName(index)} av ${count}`}
        {what && ` – ${what}`}
      </span>
      {!preview && audience && (
        <span className="steps-stage-badge__controls">
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => set({ audience: false })}>
            Tilbake til redigering
          </button>
        </span>
      )}
      {preview && (
        <span className="steps-stage-badge__controls">
          {manual && (
            <>
              <button type="button" className="btn btn--ghost btn--icon btn--sm" aria-label="Forrige nøkkelbilde" onClick={() => playerRef.current?.previous()}>
                <Icon name="chevron-left" size={14} />
              </button>
              <button type="button" className="btn btn--ghost btn--icon btn--sm" aria-label="Neste nøkkelbilde" data-testid="preview-next" onClick={() => playerRef.current?.next()}>
                <Icon name="chevron-right" size={14} />
              </button>
            </>
          )}
          <button type="button" className="btn btn--ghost btn--sm" data-testid="preview-stop" onClick={() => stopHere()}>
            Stopp
          </button>
        </span>
      )}
    </div>
  )
}

/** Stans, og bli stående på nøkkelbildet som vises. */
export function stopHere(): void {
  const { stopPreview, previewIndex } = usePrototype.getState()
  stopPreview(previewIndex)
}
