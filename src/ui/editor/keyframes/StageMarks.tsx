/**
 * Laget over sliden som tar imot pekeren mens et nøkkelbilde redigeres
 * (§ 24.2 J): trykk velger, og drag flytter det valgte.
 *
 * Tilstanden under pekeren står her, ikke i scenen, så sliden under ikke
 * tegnes på nytt mens pekeren beveger seg. Et drag flytter elementet rett i
 * tegningen (`setLiveOffset`) og blir én kommando når det slippes.
 */

import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  type RefObject,
} from 'react'
import { rectContainsPoint } from '../../../domain/geometry'
import type { ElementId } from '../../../domain/keyframes/types'
import { useEditorStore } from '../../../state/store'
import { claimEscape } from '../../components/gradient/claimEscape'
import { hasOpenDialog } from '../../components/openDialog'
import { setLiveOffset } from '../../slide/poseMotion'
import { useSlideRender } from '../../slide/SlideRenderContext'
import { isDrag } from './dragOffset'
import { hitTargets, levelsAt, pressSelection, shiftPressSelection } from './hitTest'
import { pathTo, valuesCommand } from './keyframeEdits'
import { useKeyframeWorkspace } from './keyframeWorkspaceStore'
import { draggedTo, moveStageDrag, movableSelection, startStageDrag, type StageDrag } from './stageDrag'
import { StageOverlay, type DragView } from './StageOverlay'
import type { KeyframeEditing } from './useKeyframeEditing'
import { useMeasuredElements } from './useMeasuredElements'

/** Et trykk som holdes, og draget det kan bli til. */
interface Press {
  pointerId: number
  start: { x: number; y: number; at: number }
  /** Nivåene under pekeren da den ble trykket ned. */
  levels: readonly ElementId[]
  add: boolean
  /** Pekeren har beveget seg for langt til å være et trykk. */
  moved: boolean
  drag: StageDrag | null
  /** Legg elementene tilbake der nøkkelbildet setter dem, og gi fra deg Escape. */
  release: () => void
}

/** Det scenen trenger å vite om trykket: visningen skal ikke flyttes av den samme fingeren. */
export interface StagePress {
  /** Trykket som holdes, traff noe på sliden. */
  holdsElement: () => boolean
  cancel: () => void
}

const NO_RELEASE = (): void => undefined

export function StageMarks({
  editing,
  rootRef,
  scale,
  paused,
  pressRef,
}: {
  editing: KeyframeEditing
  /** Elementet sliden er tegnet i. */
  rootRef: RefObject<HTMLElement | null>
  scale: number
  /** Noe annet dekker scenen og eier Escape. */
  paused: boolean
  pressRef: Ref<StagePress>
}) {
  const { slide, pose, elements, geometry, target } = editing
  const { theme } = useSlideRender()
  const run = useEditorStore((state) => state.run)
  const selection = useKeyframeWorkspace((state) => state.selection)
  const audience = useKeyframeWorkspace((state) => state.audience)
  const pointed = useKeyframeWorkspace((state) => state.pointed)
  const select = useKeyframeWorkspace((state) => state.select)
  const [measured, measure] = useMeasuredElements(rootRef, slide, pose)
  const targets = useMemo(() => hitTargets(slide, theme, geometry, pose, measured), [slide, theme, geometry, pose, measured])
  const [hover, setHover] = useState<ElementId | null>(null)
  const [view, setView] = useState<DragView | null>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const press = useRef<Press | null>(null)

  const cancel = (): void => {
    const current = press.current
    press.current = null
    current?.release()
    setView(null)
  }

  useImperativeHandle(pressRef, () => ({ holdsElement: () => (press.current?.levels.length ?? 0) > 0, cancel }))

  // Endres sliden under et drag – angre, eller en annen slide – gjelder det ikke lenger.
  useEffect(
    () => () => {
      if (press.current?.drag) cancel()
    },
    [slide, pose],
  )

  // Escape går ett nivå ut: fra teksten til panelet, til kortet, og til slutt til ingenting.
  useEffect(() => {
    if (paused || selection.length === 0) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || press.current?.drag || hasOpenDialog()) return
      // I et felt, og på knappene i et skjema, tilhører Escape feltet eller skjemaet.
      if (event.target instanceof Element && event.target.closest('input, textarea, select, form, [contenteditable="true"]')) return
      event.preventDefault()
      const outer = selection.length === 1 ? pathTo(elements, selection[0]).at(-2) : undefined
      select(outer ? [outer.id] : [])
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [paused, selection, elements, select])

  const levelsUnder = (event: { clientX: number; clientY: number }): ElementId[] => {
    const origin = layerRef.current!.getBoundingClientRect()
    return levelsAt(targets, (event.clientX - origin.left) / scale, (event.clientY - origin.top) / scale)
  }

  const choose = (id: ElementId, add: boolean): void => select(add ? shiftPressSelection([id], selection) : [id])

  /** Trykket er blitt et drag: velg det som skal flyttes, og finn hvor det kan flyttes. */
  const beginDrag = (current: Press): void => {
    const origin = layerRef.current!.getBoundingClientRect()
    const at = { x: (current.start.x - origin.left) / scale, y: (current.start.y - origin.top) / scale }
    // Et drag i noe som er valgt, flytter hele utvalget. Ellers velges objektet under pekeren.
    const within = selection.some((id) => {
      const chosen = targets.find((candidate) => candidate.id === id)
      return current.levels.includes(id) || (chosen !== undefined && rectContainsPoint(chosen.box, at.x, at.y))
    })
    const chosen = within ? selection : current.levels.slice(0, 1)
    if (!within && chosen.length > 0) select(current.add ? [...selection, ...chosen] : chosen)
    const ids = movableSelection(elements, chosen)
    const root = rootRef.current
    if (ids.length === 0 || !root) return
    const start = { x: current.start.x / scale, y: current.start.y / scale, at: current.start.at }
    current.drag = startStageDrag({ slide, geometry, pose, measured: measure() }, ids, start, scale)
    const freeEscape = claimEscape(() => {
      cancel()
      return true
    })
    current.release = () => {
      freeEscape()
      for (const id of ids) setLiveOffset(root, slide, pose, id, null)
    }
  }

  const onPointerDown = (event: ReactPointerEvent): void => {
    if (event.button !== 0 || (event.target as Element).closest('button')) return
    if (press.current) {
      // En finger til er et knip, som hører til visningen.
      cancel()
      return
    }
    const levels = levelsUnder(event)
    press.current = {
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY, at: event.timeStamp },
      levels,
      add: event.shiftKey,
      moved: false,
      drag: null,
      release: NO_RELEASE,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    // Et tall som skrives, er ferdig når man trykker på sliden.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  const onPointerMove = (event: ReactPointerEvent): void => {
    const current = press.current
    if (!current) {
      const next = audience || event.pointerType !== 'mouse' ? null : (pressSelection(levelsUnder(event), selection)[0] ?? null)
      setHover((previous) => (previous === next ? previous : next))
      return
    }
    if (event.pointerId !== current.pointerId) return
    if (!current.moved) {
      if (!isDrag(current.start, { x: event.clientX, y: event.clientY })) return
      current.moved = true
      setHover(null)
      beginDrag(current)
    }
    if (!current.drag || !rootRef.current) return
    // Flere pekerpunkter kan være slått sammen til én hendelse; retningen leses av alle.
    const merged = event.nativeEvent.getCoalescedEvents?.() ?? []
    for (const point of merged.length > 0 ? merged : [event.nativeEvent]) {
      current.drag = moveStageDrag(current.drag, { x: point.clientX / scale, y: point.clientY / scale, at: point.timeStamp }, event.shiftKey)
    }
    const to = draggedTo(current.drag)
    for (const { id, live } of to) setLiveOffset(rootRef.current, slide, pose, id, live)
    setView({ to, axis: current.drag.pointer.axis })
  }

  const onPointerUp = (event: ReactPointerEvent): void => {
    const current = press.current
    if (!current || event.pointerId !== current.pointerId) return
    press.current = null
    if (current.drag) {
      const to = draggedTo(current.drag)
      const values = Object.fromEntries(to.map(({ id, values: at }) => [id, at]))
      // Slippes draget der det begynte, er ingenting endret, og det lages ikke noe nøkkelbilde.
      if (to.some(({ live }) => live.x !== 0 || live.y !== 0)) run('Forskyv i nøkkelbildet', valuesCommand(target, values))
      // Etter kommandoen, i samme hendelse: da står elementet stille.
      current.release()
      setView(null)
    } else if (!current.moved) {
      select(current.add ? shiftPressSelection(current.levels, selection) : pressSelection(current.levels, selection))
    }
  }

  return (
    <div
      ref={layerRef}
      className="kf-marks"
      data-testid="keyframe-marks"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={cancel}
      onPointerLeave={() => setHover(null)}
    >
      {!audience && (
        <StageOverlay targets={targets} scale={scale} selection={selection} hover={pointed ?? hover} drag={view} onChoose={choose} />
      )}
    </div>
  )
}
