/**
 * Nøkkelbildene til den aktive sliden, foldet ut under den i filmstripen
 * (§ 24.2 J).
 *
 * Hver miniatyr viser sliden i sitt nøkkelbilde. Overgangen inn dit står
 * mellom den og den forrige, så det er tydelig hvilken bevegelse tiden gjelder;
 * et trykk på den åpner innstillingene for den i flaten. Samme sted settes et
 * nytt nøkkelbilde inn.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react'
import { DndContext, closestCenter, useSensors, type Announcements, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../../../domain/constants'
import { slideKeyframes } from '../../../../domain/keyframes/pose'
import type { Keyframe } from '../../../../domain/keyframes/types'
import { authoredPage } from '../../../../domain/pages'
import type { Slide } from '../../../../domain/types'
import { SEPARATOR, type MenuEntry } from '../../../components/contextMenu'
import { Icon } from '../../../components/Icon'
import { MenuButton } from '../../../components/MenuButton'
import { PagePicture, Thumb } from '../../FilmstripThumb'
import { useSurfacePointerSensor, withinTheList } from '../../dragActivation'
import { useThemeWorkspace } from '../../theme/themeWorkspaceStore'
import { useEntryMenu, type EntryMenu } from '../../useEntryMenu'
import { useKeyframeWorkspace } from '../keyframeWorkspaceStore'
import { keyframeName, transitionSummary } from '../labels'
import { duplicate, insertAfter, moveTo, remove, removeAll } from './keyframeActions'

/** Vis nøkkelbildet på scenen. På en liten skjerm er flaten foldet sammen mens stripen er åpen. */
function openKeyframe(id: string): void {
  useKeyframeWorkspace.getState().selectKeyframe(id)
  useThemeWorkspace.getState().expand()
}

/** Det en skjermleser hører mens et nøkkelbilde dras. */
function announcements(place: (id: string | number) => number): Announcements {
  return {
    onDragStart: ({ active }) => `Nøkkelbilde ${place(active.id)} er løftet.`,
    onDragOver: ({ over }) => (over ? `Over plass ${place(over.id)}.` : undefined),
    onDragEnd: ({ over }) => (over ? `Nøkkelbildet er sluppet på plass ${place(over.id)}.` : 'Nøkkelbildet er sluppet.'),
    onDragCancel: () => 'Flyttingen er avbrutt. Nøkkelbildet er på samme plass.',
  }
}

export function KeyframeList({
  slide,
  drawn,
  shownId,
  width,
}: {
  slide: Slide
  /** Sliden slik den tegnes, med et utkast om et er i gang. */
  drawn: Slide
  /** Nøkkelbildet flaten viser. */
  shownId: string | null
  /** Bredden på en miniatyr her; mindre enn slidens egen, se `keyframeWidth`. */
  width: number
}) {
  const keyframes = useMemo(() => slideKeyframes(slide), [slide])
  const ids = useMemo(() => keyframes.map(({ id }) => id), [keyframes])
  // Miniatyrene viser også det en glidebryter er i ferd med å endre, som scenen.
  const pictured = useMemo(() => new Map(slideKeyframes(drawn).map((keyframe) => [keyframe.id, keyframe])), [drawn])
  const rootRef = useRef<HTMLDivElement>(null)

  /*
   * Foldes listen sammen mens tastaturet er i den, går det til sliden den
   * hørte til i stedet for å bli borte.
   */
  useLayoutEffect(() => {
    const root = rootRef.current
    return () => {
      if (root?.contains(document.activeElement)) {
        root.closest('.filmstrip__slot')?.querySelector<HTMLElement>('.filmstrip__thumb')?.focus({ preventScroll: true })
      }
    }
  }, [])

  /*
   * Et nøkkelbilde som slettes med tastaturet, tar fokuset med seg. Det som er
   * valgt etterpå, får det, så neste Delete gjelder det. Én oppgave senere: da
   * har butikken valgt det nærmeste som er igjen.
   */
  const refocusAfterRemoval = useRef(false)
  useEffect(() => {
    if (!refocusAfterRemoval.current) return
    refocusAfterRemoval.current = false
    const timer = window.setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return
      const root = rootRef.current
      const next = root?.querySelector<HTMLElement>('[aria-current="true"]') ?? root?.querySelector<HTMLElement>('.filmstrip-keyframes__add')
      next?.focus({ preventScroll: true })
    })
    return () => window.clearTimeout(timer)
  }, [ids])

  const sensors = useSensors(useSurfacePointerSensor())
  const onDragEnd = ({ active, over }: DragEndEvent): void => {
    if (over && over.id !== active.id) moveTo(slide.id, String(active.id), ids.indexOf(String(over.id)))
  }

  return (
    <div ref={rootRef} className="filmstrip-keyframes">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[withinTheList]}
        accessibility={{ announcements: announcements((id) => ids.indexOf(String(id)) + 1) }}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {keyframes.length > 0 && (
            <ol className="filmstrip-keyframes__list" aria-label="Nøkkelbilder" data-testid="keyframe-list">
              {keyframes.map((keyframe, index) => (
                <KeyframeItem
                  key={keyframe.id}
                  slide={slide}
                  drawn={drawn}
                  keyframe={keyframe}
                  pictured={pictured.get(keyframe.id) ?? keyframe}
                  index={index}
                  ids={ids}
                  shown={keyframe.id === shownId}
                  width={width}
                  onRemove={() => {
                    refocusAfterRemoval.current = remove(slide.id, keyframe.id)
                  }}
                />
              ))}
            </ol>
          )}
        </SortableContext>
      </DndContext>
      <button
        type="button"
        className="filmstrip-keyframes__add"
        data-testid="keyframe-add"
        title={keyframes.length > 0 ? 'Nytt nøkkelbilde, likt det siste' : 'Det første nøkkelbildet, likt sliden slik den er'}
        onClick={() => insertAfter(slide.id)}
      >
        <Icon name="plus" size={13} /> Nytt nøkkelbilde
      </button>
    </div>
  )
}

function KeyframeItem({
  slide,
  drawn,
  keyframe,
  pictured,
  index,
  ids,
  shown,
  width,
  onRemove,
}: {
  slide: Slide
  drawn: Slide
  keyframe: Keyframe
  /** Nøkkelbildet slik det tegnes; se `drawn`. */
  pictured: Keyframe
  index: number
  ids: readonly string[]
  shown: boolean
  width: number
  onRemove: () => void
}) {
  const name = keyframeName(index)
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: keyframe.id })
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition }
  const menu: EntryMenu = {
    owner: `keyframe-menu-${keyframe.id}`,
    title: name,
    entries: () => keyframeMenu(slide.id, ids, index, onRemove),
    remove: onRemove,
  }
  const entry = useEntryMenu(menu)

  return (
    <li ref={setNodeRef} className="filmstrip-keyframe" style={style} data-dragging={isDragging ? '' : undefined}>
      <Junction slideId={slide.id} keyframe={keyframe} index={index} previousId={ids[index - 1] ?? null} />
      <div
        {...entry}
        className={shown ? 'filmstrip-keyframe__item filmstrip-keyframe__item--shown' : 'filmstrip-keyframe__item'}
        data-keyframe-id={keyframe.id}
      >
        <div className="filmstrip-keyframe__side">
          <span className="filmstrip-keyframe__number">{index + 1}</span>
          <MenuButton
            id={menu.owner}
            label={`Flere handlinger for ${name.toLowerCase()}`}
            title={name}
            tooltip="Flere handlinger"
            icon="more"
            className="btn--icon menu-button--icon filmstrip-keyframe__more"
            testId="keyframe-more"
            entries={menu.entries}
          />
        </div>
        <button
          type="button"
          className="filmstrip__thumb filmstrip-keyframe__thumb"
          style={{ width, height: (width * SLIDE_HEIGHT) / SLIDE_WIDTH }}
          data-testid="keyframe-thumb"
          data-drag-activation="surface"
          {...listeners}
          aria-label={index === 0 ? name : `${name}. ${transitionSummary(keyframe.entry)}`}
          aria-current={shown ? 'true' : undefined}
          onClick={(event) => {
            openKeyframe(keyframe.id)
            // Safari gir ikke en knapp fokus når den klikkes; se `SlideThumb`.
            event.currentTarget.focus({ preventScroll: true })
          }}
        >
          <Thumb width={width}>
            <PagePicture page={authoredPage(drawn)} keyframe={pictured} />
          </Thumb>
        </button>
      </div>
    </li>
  )
}

/** Overgangen inn til nøkkelbildet, og plassen foran det der et nytt kan settes inn. */
function Junction({
  slideId,
  keyframe,
  index,
  previousId,
}: {
  slideId: string
  keyframe: Keyframe
  index: number
  previousId: string | null
}) {
  const place = index === 0 ? 'først' : `mellom ${index} og ${index + 1}`
  return (
    <div className="filmstrip-junction" data-first={index === 0 ? '' : undefined}>
      {index > 0 && (
        <button
          type="button"
          className="filmstrip-junction__time"
          data-auto={keyframe.entry?.start === 'auto' ? '' : undefined}
          data-testid="keyframe-transition"
          title={`Overgangen fra nøkkelbilde ${index} til ${index + 1}. Trykk for å endre den.`}
          onClick={() => {
            openKeyframe(keyframe.id)
            // Uten et valgt element viser flaten innstillingene for overgangen.
            useKeyframeWorkspace.getState().select([])
          }}
        >
          {transitionSummary(keyframe.entry)}
        </button>
      )}
      <button
        type="button"
        className="filmstrip-junction__insert"
        data-testid="keyframe-insert"
        aria-label={`Nytt nøkkelbilde ${place}`}
        title={index === 0 ? 'Sett inn et nøkkelbilde først' : 'Sett inn et nøkkelbilde her'}
        onClick={() => insertAfter(slideId, previousId)}
      >
        <Icon name="plus" size={11} />
      </button>
    </div>
  )
}

function keyframeMenu(slideId: string, ids: readonly string[], index: number, onRemove: () => void): MenuEntry[] {
  const id = ids[index]
  return [
    { kind: 'action', id: 'keyframe-move-up', label: 'Flytt opp', icon: 'arrow-up', testId: 'keyframe-move-up', disabled: index === 0, onSelect: () => moveTo(slideId, id, index - 1) },
    { kind: 'action', id: 'keyframe-move-down', label: 'Flytt ned', icon: 'arrow-down', testId: 'keyframe-move-down', disabled: index === ids.length - 1, onSelect: () => moveTo(slideId, id, index + 1) },
    { kind: 'action', id: 'keyframe-duplicate', label: 'Dupliser, også overgangen', icon: 'duplicate', testId: 'keyframe-duplicate', onSelect: () => duplicate(slideId, id) },
    SEPARATOR,
    { kind: 'action', id: 'keyframe-before', label: 'Nytt nøkkelbilde før', icon: 'plus', testId: 'keyframe-insert-before', onSelect: () => insertAfter(slideId, ids[index - 1] ?? null) },
    { kind: 'action', id: 'keyframe-after', label: 'Nytt nøkkelbilde etter', icon: 'plus', testId: 'keyframe-insert-after', onSelect: () => insertAfter(slideId, id) },
    { kind: 'action', id: 'keyframe-delete', label: 'Slett', icon: 'trash', danger: true, testId: 'keyframe-delete', onSelect: onRemove },
    { kind: 'action', id: 'keyframe-delete-all', label: 'Fjern alle nøkkelbildene', icon: 'trash', danger: true, testId: 'keyframe-delete-all', onSelect: () => removeAll(slideId) },
  ]
}
