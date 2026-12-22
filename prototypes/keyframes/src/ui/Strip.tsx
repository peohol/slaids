/** Filmstripen: slidene, og nøkkelbildene til den aktive sliden foldet ut under den. */

import { memo, useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../../../src/domain/constants'
import type { Slide } from '../../../../src/domain/types'
import { anchorInside, useContextMenu, type MenuEntry } from '../../../../src/ui/components/contextMenu'
import { Icon } from '../../../../src/ui/components/Icon'
import { MenuButton } from '../../../../src/ui/components/MenuButton'
import type { Keyframe } from '../model/types'
import { KeyframedSlide } from '../render/KeyframedSlide'
import { framesOf, usePrototype } from '../store'
import { keyframeName, transitionSummary } from './labels'

const SLIDE_THUMB = 168
const FRAME_THUMB = 124

const Thumb = memo(function Thumb({ slide, keyframe, width }: { slide: Slide; keyframe: Keyframe | undefined; width: number }) {
  return (
    <div className="kf-thumb" style={{ width, height: (width * SLIDE_HEIGHT) / SLIDE_WIDTH }}>
      <div
        inert
        data-surface-blur="off"
        style={{ width: SLIDE_WIDTH, height: SLIDE_HEIGHT, transform: `scale(${width / SLIDE_WIDTH})`, transformOrigin: 'top left', pointerEvents: 'none' }}
      >
        <KeyframedSlide slide={slide} keyframe={keyframe} />
      </div>
    </div>
  )
})

export function Strip() {
  const slides = usePrototype((state) => state.doc.deck.slides)
  const slideId = usePrototype((state) => state.slideId)
  const keyframes = usePrototype((state) => state.doc.keyframes)
  const selectSlide = usePrototype((state) => state.selectSlide)
  const index = usePrototype((state) => (state.preview ? state.previewIndex : state.index))
  const count = usePrototype((state) => framesOf(state).length)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const item = list.current?.querySelector('[data-current]') ?? list.current?.querySelector('.filmstrip__item--active')
    item?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [slideId, index, count])

  return (
    <nav className="filmstrip" aria-label="Slides">
      <div ref={list} className="filmstrip__list" style={{ gap: 10 }}>
        {slides.map((slide, number) => {
          const active = slide.id === slideId
          const count = keyframes[slide.id]?.length ?? 0
          return (
            <div key={slide.id} className="filmstrip__slot">
              <div className={active ? 'filmstrip__item filmstrip__item--active' : 'filmstrip__item'}>
                <div className="filmstrip__handle" onClick={() => selectSlide(slide.id)}>
                  <div className="filmstrip__index">
                    <span className="filmstrip__number">{number + 1}</span>
                    {number === 0 && <span className="filmstrip__badge">Forside</span>}
                    {count > 0 && (
                      <span className="filmstrip__mark" title={`${count} nøkkelbilder`}>
                        <Icon name="steps" size={12} />
                        {count}
                      </span>
                    )}
                  </div>
                  <button type="button" className="filmstrip__thumb" aria-label={`Slide ${number + 1}`} aria-current={active ? 'true' : undefined} data-testid="slide-thumb">
                    <Thumb slide={slide} keyframe={undefined} width={SLIDE_THUMB} />
                  </button>
                </div>
              </div>
              {active && count > 0 && <FrameList slide={slide} />}
            </div>
          )
        })}
      </div>
    </nav>
  )
}

function FrameList({ slide }: { slide: Slide }) {
  const frames = usePrototype(framesOf)
  const insert = usePrototype((state) => state.insert)
  const move = usePrototype((state) => state.move)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const onDragEnd = ({ active, over }: DragEndEvent): void => {
    if (!over) return
    const at = (id: unknown) => frames.findIndex((frame) => frame.id === id)
    move(at(active.id), at(over.id))
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={frames.map((frame) => frame.id)} strategy={verticalListSortingStrategy}>
        <ol className="kf-frames" aria-label="Nøkkelbilder" data-testid="frames">
          {frames.map((frame, index) => (
            <FrameItem key={frame.id} slide={slide} frame={frame} index={index} count={frames.length} />
          ))}
        </ol>
      </SortableContext>
      <button type="button" className="kf-add" data-testid="add-keyframe" title="Nytt nøkkelbilde, likt det forrige" onClick={() => insert(frames.length)}>
        <Icon name="plus" size={13} /> Nytt nøkkelbilde
      </button>
    </DndContext>
  )
}

function FrameItem({ slide, frame, index, count }: { slide: Slide; frame: Keyframe; index: number; count: number }) {
  const active = usePrototype((state) => (state.preview ? state.previewIndex : state.index) === index)
  const selectKeyframe = usePrototype((state) => state.selectKeyframe)
  const openMenu = useContextMenu((state) => state.open)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: frame.id })
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition, zIndex: isDragging ? 2 : undefined }
  const name = keyframeName(index)
  return (
    <li ref={setNodeRef} className="kf-frame" style={style} data-dragging={isDragging || undefined}>
      <Junction frame={frame} index={index} />
      <div
        className="kf-frame__item"
        data-current={active || undefined}
        onContextMenu={(event) => {
          event.preventDefault()
          openMenu({ anchor: { x: event.clientX, y: event.clientY }, title: name, entries: frameMenu(index, count) })
        }}
      >
        <button
          type="button"
          className="kf-frame__main"
          {...attributes}
          {...listeners}
          aria-label={index === 0 ? name : `${name}, ${transitionSummary(frame)}`}
          aria-current={active ? 'step' : undefined}
          data-testid="keyframe-thumb"
          onClick={() => selectKeyframe(index)}
          onKeyDown={(event) => {
            if (event.key === 'Delete' || event.key === 'Backspace') {
              event.preventDefault()
              if (!event.repeat) usePrototype.getState().remove(index)
            } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
              event.preventDefault()
              openMenu({ anchor: anchorInside(event.currentTarget), title: name, entries: frameMenu(index, count), keyboard: true })
            } else listeners?.onKeyDown?.(event)
          }}
        >
          <span className="kf-frame__number">{index + 1}</span>
          <Thumb slide={slide} keyframe={frame} width={FRAME_THUMB} />
        </button>
        <MenuButton id={`frame-${frame.id}`} label={`Handlinger for ${name.toLowerCase()}`} title={name} tooltip="Flere handlinger" icon="more" className="btn--ghost btn--icon menu-button--icon kf-frame__more" testId="keyframe-more" entries={() => frameMenu(index, count)} />
      </div>
    </li>
  )
}

/** Mellom to nøkkelbilder: overgangen til det neste, og stedet å sette inn et nytt. */
function Junction({ frame, index }: { frame: Keyframe; index: number }): ReactNode {
  const insert = usePrototype((state) => state.insert)
  const selectKeyframe = usePrototype((state) => state.selectKeyframe)
  const select = usePrototype((state) => state.select)
  return (
    <div className="kf-junction" data-first={index === 0 || undefined}>
      {index > 0 && (
        <button
          type="button"
          className="kf-junction__time"
          data-auto={frame.start === 'auto' || undefined}
          title={`Overgangen til nøkkelbilde ${index + 1}. Trykk for å stille på den.`}
          data-testid="transition-summary"
          onClick={() => {
            selectKeyframe(index)
            select([])
          }}
        >
          {transitionSummary(frame)}
        </button>
      )}
      <button type="button" className="kf-junction__insert" aria-label={index === 0 ? 'Nytt nøkkelbilde først' : `Nytt nøkkelbilde før nummer ${index + 1}`} title={index === 0 ? 'Sett inn først' : 'Sett inn her'} data-testid="insert-keyframe" onClick={() => insert(index)}>
        <Icon name="plus" size={11} />
      </button>
    </div>
  )
}

function frameMenu(index: number, count: number): MenuEntry[] {
  const { insert, duplicate, move, remove, clearAll } = usePrototype.getState()
  return [
    { kind: 'action', id: 'before', label: 'Nytt nøkkelbilde før', icon: 'plus', onSelect: () => insert(index) },
    { kind: 'action', id: 'after', label: 'Nytt nøkkelbilde etter', icon: 'plus', onSelect: () => insert(index + 1) },
    { kind: 'action', id: 'duplicate', label: 'Dupliser, også overgangen', icon: 'duplicate', onSelect: () => duplicate(index) },
    { kind: 'separator' },
    { kind: 'action', id: 'up', label: 'Flytt opp', icon: 'arrow-up', disabled: index === 0, onSelect: () => move(index, index - 1) },
    { kind: 'action', id: 'down', label: 'Flytt ned', icon: 'arrow-down', disabled: index === count - 1, onSelect: () => move(index, index + 1) },
    { kind: 'action', id: 'delete', label: 'Slett nøkkelbildet', icon: 'trash', danger: true, onSelect: () => remove(index) },
    { kind: 'action', id: 'clear', label: 'Fjern alle nøkkelbildene', icon: 'trash', danger: true, onSelect: clearAll },
  ]
}
