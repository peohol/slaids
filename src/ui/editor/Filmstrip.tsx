/**
 * Slide filmstrip: thumbnails, reordering, and slide-level actions.
 *
 * Thumbnails are the same `SlideView` the stage uses, scaled down — so a
 * thumbnail can never misrepresent the slide.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  SortableContext,
  rectSortingStrategy,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useDndContext } from '@dnd-kit/core'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../domain/constants'
import { deleteSlide, duplicateSlide, moveSlide } from '../../domain/commands'
import { describeError } from '../../domain/result'
import { HUMAN_EDIT } from '../../domain/commands/manualLayout'
import { canHaveKeyframes } from '../../domain/keyframes/elements'
import { slideKeyframes } from '../../domain/keyframes/pose'
import { authoredPage, type DeckPage } from '../../domain/pages'
import { useEditorStore, useShownPresentation } from '../../state/store'
import { notify } from '../../state/toast'
import type { Presentation, Slide } from '../../domain/types'
import { useContainerBox, type ContainerBox } from '../slide/useFitScale'
import { Icon } from '../components/Icon'
import { MenuButton } from '../components/MenuButton'
import { slideMenu, type SlideMenuHandlers } from './contextMenu/slideMenu'
import { FilmstripInsert } from './FilmstripInsert'
import { PagePicture, Thumb, ThumbRenderScope } from './FilmstripThumb'
import { KeyframeList } from './keyframes/filmstrip/KeyframeList'
import { useKeyframeWorkspace } from './keyframes/keyframeWorkspaceStore'
import {
  NEW_PAGE_OPTIONS,
  insertionIndex,
  newPageEntries,
  pageKindName,
  pageName,
  placementText,
  type NewPageRequest,
} from './pageKinds'
import { useEntryMenu, type EntryMenu } from './useEntryMenu'

/**
 * The desktop strip's thumbnail, and the narrowest one anywhere.
 *
 * It is a column beside the stage there, so its width is a constant: the strip
 * has exactly as much room as `--filmstrip-width` gives it, whatever the deck.
 */
const THUMB_WIDTH = 168

/** Miniatyren til et nøkkelbilde i stripen. */
const KEYFRAME_WIDTH = 148

/** The space between entries. Set from here so the arithmetic below owns it. */
const STRIP_GAP = 10

/**
 * How much of the overview a single thumbnail may fill before the list starts
 * using columns instead.
 *
 * Not a taste: a page that fills the whole overview hides the fact that there
 * is anything under it, and the one thing a slide overview has to show is that
 * the deck goes on.
 */
const MAX_THUMB_SHARE = 0.6

export interface StripLayout {
  columns: number
  /** How wide each thumbnail is drawn, in CSS pixels. */
  width: number
}

/**
 * The overview's shape, from the room it actually has.
 *
 * Upright, a phone's panel is narrower than one thumbnail's comfortable height
 * allows, so the answer is one column of full-width pages. On its side the same
 * panel is wide and short, and the same rule answers with four smaller ones.
 * Nothing here is a breakpoint or a device: it is the box, divided until a page
 * fits in it twice over.
 */
export function stripLayout(box: ContainerBox): StripLayout {
  // Nothing measured yet: the desktop's own column, which is also the answer
  // for every surface until the observer reports one.
  if (box.width <= 0 || box.height <= 0) return { columns: 1, width: THUMB_WIDTH }
  const widest = box.height * MAX_THUMB_SHARE * (SLIDE_WIDTH / SLIDE_HEIGHT)
  const perColumn = (columns: number): number => (box.width - STRIP_GAP * (columns - 1)) / columns
  // Divide until a page is short enough to leave the next row showing — but
  // never into columns narrower than the strip draws one.
  let columns = 1
  while (perColumn(columns) > widest && perColumn(columns + 1) >= THUMB_WIDTH) columns += 1
  return { columns, width: perColumn(columns) }
}

/**
 * Hvor brede nøkkelbildenes miniatyrer er. Ved siden av dem står nummeret og
 * menyen. Stripen har nettopp plass til det; i oversikten fyller slidens egen
 * miniatyr hele bredden, så der er nøkkelbildene halvparten så store.
 */
export const keyframeWidth = (slideWidth: number, overview: boolean): number => (overview ? slideWidth / 2 : KEYFRAME_WIDTH)

/** Where a scroll box and one of its entries currently are, in CSS pixels. */
export interface ScrollGeometry {
  /** The box's current `scrollTop`. */
  scrollTop: number
  /** How much of the content the box shows at once (`clientHeight`). */
  viewHeight: number
  /** The whole content's height (`scrollHeight`). */
  contentHeight: number
  /** The entry's top, measured from the top of the box's visible area. */
  itemTop: number
  itemHeight: number
}

/**
 * The `scrollTop` that puts an entry in the middle of its scroll box — or as
 * near the middle as the box can get, when the entry is so close to either end
 * that centring it would mean scrolling past the content.
 */
export function centredScrollTop(geometry: ScrollGeometry): number {
  const { scrollTop, viewHeight, contentHeight, itemTop, itemHeight } = geometry
  const target = scrollTop + itemTop + itemHeight / 2 - viewHeight / 2
  return Math.min(Math.max(0, target), Math.max(0, contentHeight - viewHeight))
}

/**
 * Keeps the page being shown in the middle of the strip.
 *
 * It follows the page, not the scroll: it moves the list when a different page
 * becomes the shown one — however that happened, a click, an arrow key, the
 * wheel over the stage — and leaves it alone otherwise, so the strip can still
 * be scrolled by hand to look at the rest of the deck. The first placement, and
 * any placement after the thumbnails are resized, is instant: there is nothing
 * to follow, only a place to be.
 *
 * A page that moves while it is the shown one keeps its id, so the call that
 * moved it asks to be followed with the returned function. Only that call does:
 * a slide dragged past the shown one moves it too, but nobody asked to look.
 *
 * Mens nøkkelbilder redigeres, er det nøkkelbildet som vises som følges. Det
 * følges også når det flyttes: det er alltid det valgte som er flyttet. Stripen
 * blir lavere når flaten for dem foldes ut eller dras høyere, og da legges det
 * i midten på nytt.
 *
 * Tastaturet følger med når det står på miniatyren som ble forlatt, så Delete
 * etter en piltast gjelder det som vises, og ikke det man kom fra.
 */
function useFollowedEntry(
  listRef: React.RefObject<HTMLDivElement | null>,
  activePageId: string | null,
  activeKeyframe: { id: string; index: number } | null,
  layout: StripLayout,
  /** Høyden på stripen når det som vises, også skal holdes i midten når den endres. */
  height: number | null,
): () => void {
  const [request, setRequest] = useState(0)
  const keyframeId = activeKeyframe?.id ?? null
  const place = activeKeyframe?.index ?? null
  const followed = useRef<{ pageId: string; keyframeId: string | null; place: number | null; request: number } | null>(null)
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list || activePageId === null) return
    const page = list.querySelector<HTMLElement>(`[data-page-id="${window.CSS.escape(activePageId)}"]`)
    const item =
      keyframeId === null
        ? page
        : (page?.parentElement?.querySelector<HTMLElement>(`[data-keyframe-id="${window.CSS.escape(keyframeId)}"]`) ?? page)
    if (!item) return
    const listBox = list.getBoundingClientRect()
    const itemBox = item.getBoundingClientRect()
    const top = centredScrollTop({
      scrollTop: list.scrollTop,
      viewHeight: list.clientHeight,
      contentHeight: list.scrollHeight,
      itemTop: itemBox.top - listBox.top - list.clientTop,
      itemHeight: itemBox.height,
    })
    const previous = followed.current
    followed.current = { pageId: activePageId, keyframeId, place, request }
    const turned =
      previous !== null &&
      (previous.pageId !== activePageId || (previous.keyframeId !== null && previous.keyframeId !== keyframeId))
    const moved =
      turned || (previous !== null && (previous.keyframeId !== keyframeId || previous.place !== place || previous.request !== request))
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    list.scrollTo({ top, behavior: moved && !still ? 'smooth' : 'instant' })

    if (!turned) return
    const left = list.querySelector(`[data-page-id="${window.CSS.escape(previous.pageId)}"]`)?.parentElement
    const focused = document.activeElement
    if (focused?.matches('.filmstrip__thumb') && left?.contains(focused)) {
      item.querySelector<HTMLElement>('.filmstrip__thumb')?.focus({ preventScroll: true })
    }
  }, [listRef, activePageId, keyframeId, place, request, layout.columns, layout.width, height])
  return () => setRequest((count) => count + 1)
}

/**
 * One authored slide in the strip.
 *
 * Everything above the menu button — the number row and the thumbnail — is
 * both the way to the slide and the way to move it: a click navigates, a press
 * that moves (or, on a touch screen, rests) starts the drag. Which of the two a
 * press becomes is decided by `data-drag-activation` — see
 * `dragActivation.ts` — so the surface can carry the drag listeners without
 * ever swallowing an ordinary click. The grip keeps the immediate activation a
 * dedicated handle should have, and is the affordance that says this entry
 * can be moved at all.
 *
 * Everything else a page can have done to it is in its menu (`slideMenu`):
 * one visible button on every entry, the same list from a right-click and from
 * Shift+F10 on the thumbnail. That is also the way to reorder without
 * dragging, for a finger and for the keyboard.
 *
 * The front page is the one authored slide that is neither a drag surface nor
 * a place to drop one: it is what the deck opens with, so it has no grip and
 * nothing lands in its place by dragging. The commands still own the rule — a
 * section moved up there with the menu becomes the front page — but a gesture
 * that could only ever be refused is not offered.
 */
/** Antall tilstander på sliden, og hva de heter. */
function statesOf(slide: Slide): { count: number; label: string; testId: string } | null {
  const keyframes = canHaveKeyframes(slide) ? (slide.keyframes?.length ?? 0) : 0
  if (keyframes > 0) {
    return { count: keyframes, label: keyframes === 1 ? 'Ett nøkkelbilde' : `${keyframes} nøkkelbilder`, testId: 'filmstrip-keyframes' }
  }
  const steps = slide.kind === 'content' ? (slide.presentationSteps?.steps.length ?? 0) : 0
  if (steps === 0) return null
  return { count: steps, label: steps === 1 ? 'Ett presentasjonstrinn' : `${steps} presentasjonstrinn`, testId: 'filmstrip-steps' }
}

/**
 * Små merker i nummerraden (§ 24.1 I, § 24.2 J): en side som har sin egen
 * overgang, og hvor mange nøkkelbilder – eller presentasjonstrinn – den har.
 * Ingenting for sider som bare arver og ikke har noen: det er de fleste, og de
 * skal se ut som før.
 */
function PresentationMarks({ slide }: { slide: Slide }) {
  const states = statesOf(slide)
  const ownTransition = slide.transition !== undefined || (slide.kind === 'section' && slide.sectionTransition !== undefined)
  if (!states && !ownTransition) return null
  return (
    <span className="filmstrip__marks">
      {ownTransition && (
        <span
          className="filmstrip__mark"
          data-testid="filmstrip-transition"
          role="img"
          aria-label="Egen overgang"
          title={slide.kind === 'section' && slide.sectionTransition !== undefined ? 'Egen overgang for inndelingen' : 'Egen overgang inn til siden'}
        >
          <Icon name="transition" size={12} />
        </span>
      )}
      {states && (
        <span className="filmstrip__mark" data-testid={states.testId} role="img" aria-label={states.label} title={states.label}>
          <Icon name="steps" size={12} />
          {states.count}
        </span>
      )}
    </span>
  )
}

function SlideThumb({
  slide,
  drawn,
  index,
  active,
  width,
  onSelect,
  menu,
  insert,
  children,
}: {
  slide: Slide
  /** Sliden slik den tegnes: den samme, eller et utkast av den mens et fyll dras (`useShownPresentation`). */
  drawn: Slide
  index: number
  active: boolean
  /** How wide the thumbnail is drawn — a column on the desktop, the overview's
      own arithmetic on a phone. See `stripLayout`. */
  width: number
  onSelect: () => void
  /** The page's menu — see `slideMenu`. */
  menu: EntryMenu
  /** The gap above this slide, where a page can be put between it and the one
      before — when there is one to offer. See `FilmstripInsert`. */
  insert?: React.ReactNode
  /** Nøkkelbildene under sliden, mens de redigeres. */
  children?: React.ReactNode
}) {
  const label = pageName(slide.kind, index)
  // Content slides are what the strip is mostly made of; the other kinds wear
  // a badge that says which they are.
  const badged = slide.kind !== 'content'
  const frontPage = index === 0
  const entry = useEntryMenu(menu)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: slide.id,
    data: { kind: 'slide' },
    disabled: frontPage,
  })

  const moving = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }

  return (
    // The slot is what the sort measures, and what holds the gap above the
    // entry: the entry itself clips, and the gap is outside it. The entry, and
    // the keyframes unfolded under it, are what is drawn moving — no gap is offered while a slide is dragged, so the
    // two are the same box whenever there is a transform to apply.
    <div ref={setNodeRef} className="filmstrip__slot">
      {insert}
      <div
        className={active ? 'filmstrip__item filmstrip__item--active' : 'filmstrip__item'}
        style={moving}
        data-testid="filmstrip-item"
        data-slide-id={slide.id}
        data-page-id={slide.id}
        {...entry}
      >
        {/*
          The click is the handle's, not only the thumbnail's, so the number
          row navigates as well; the thumbnail's own click — a tap, or Enter
          from the keyboard — bubbles up to it.
        */}
        <div
          className="filmstrip__handle"
          onClick={(event) => {
            onSelect()
            /*
             * Tastaturet følger sliden som ble valgt, så Delete virker rett
             * etter et klikk. Safari gir ikke en knapp fokus når den klikkes,
             * og et klikk på nummerraden treffer ingen knapp, så fokus settes
             * her i stedet for å overlates til nettleseren.
             */
            event.currentTarget.querySelector<HTMLElement>('.filmstrip__thumb')?.focus({ preventScroll: true })
          }}
          data-drag-activation="surface"
          data-draggable={frontPage ? undefined : ''}
          {...listeners}
        >
          <div className="filmstrip__index">
            <span className="filmstrip__number">{index + 1}</span>
            {badged && <span className="filmstrip__badge">{pageKindName(slide.kind, index)}</span>}
            <PresentationMarks slide={slide} />
            {!frontPage && (
              <span className="filmstrip__grip" aria-hidden="true" data-drag-activation="immediate">
                <Icon name="grip" size={14} />
              </span>
            )}
          </div>
          <button
            type="button"
            className="filmstrip__thumb"
            style={{ width, height: (width * SLIDE_HEIGHT) / SLIDE_WIDTH }}
            data-testid="filmstrip-thumb"
            aria-label={label}
            // Semantic rather than merely outlined: which page the editor is on has
            // to be readable by something that cannot see the accent border.
            aria-current={active ? 'true' : undefined}
            // Only a slide that can be dragged is announced as sortable: on the
            // front page these would also mark the button disabled, which it is not.
            {...(frontPage ? {} : attributes)}
          >
            <Thumb width={width}>
              <PagePicture page={authoredPage(drawn)} />
            </Thumb>
          </button>
        </div>
        {/*
          Drawn over the end of the number row, where the eye already is, but
          outside the handle: a press on it neither navigates nor drags.
        */}
        <MenuButton
          id={menu.owner}
          label={`Flere handlinger for ${label.toLowerCase()}`}
          title={menu.title}
          tooltip="Flere handlinger"
          icon="more"
          className="btn--icon menu-button--icon filmstrip__more"
          testId="slide-more"
          entries={menu.entries}
        />
      </div>
      {children && <div style={moving}>{children}</div>}
    </div>
  )
}

/** «Ny slide» is the strip's own button; the other kinds are in its menu. */
const newSlide = NEW_PAGE_OPTIONS.find((option) => option.kind === 'content') ?? NEW_PAGE_OPTIONS[0]
const otherNewPages = NEW_PAGE_OPTIONS.filter((option) => option !== newSlide)

export function Filmstrip({
  presentation,
  derived,
  viewingDerivedId,
  onSelectDerived,
  onSelectAuthored,
  onRequestDelete,
  onRequestNewPage,
  overview = false,
  keyframes = false,
  onMoveToSandbox,
}: {
  presentation: Presentation
  /**
   * The generated pages: reference slides computed from the citations, and the
   * QR page while sharing is on. None of them is stored, so none of them has
   * the tools an authored slide has.
   */
  derived: DeckPage[]
  viewingDerivedId: string | null
  onSelectDerived: (pageId: string) => void
  /** Selecting an authored slide closes the derived view for good. */
  onSelectAuthored: () => void
  onRequestDelete: (slide: Slide) => void
  /** Ask for a new page: where the author pointed, or after the current slide. */
  onRequestNewPage: (request: NewPageRequest) => void
  /**
   * Whether this is the compact workspace's full-screen slide overview rather
   * than the desktop's side column.
   *
   * The only thing it changes is how big a page is drawn: same component, same
   * entries, same commands, same reorder controls. A column beside a stage has
   * a fixed width to work with; an overview has the screen.
   */
  overview?: boolean
  /**
   * Om nøkkelbildene til den valgte sliden redigeres (§ 24.2 J). Da er den
   * foldet ut, med en miniatyr per nøkkelbilde under seg.
   */
  keyframes?: boolean
  onMoveToSandbox: (slideId: string) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  /*
   * The overview's thumbnails are as big as the room allows, so the room has to
   * be measured. The same observer the stage uses, on the box the entries are
   * actually laid out in — there is no second idea anywhere of how wide a
   * thumbnail is, and therefore nothing that can disagree about it.
   */
  const box = useContainerBox(listRef)
  const layout = overview ? stripLayout(box) : { columns: 1, width: THUMB_WIDTH }
  const currentSlideId = useEditorStore((state) => state.currentSlideId)
  /*
   * Et utkast – et fyll som dras i gradienteditoren – tegnes i miniatyrene
   * også, men bare tegnes: menyene, dragene og kommandoene har dokumentet slik
   * det er lagret.
   */
  const shown = useShownPresentation()
  const drafts = useMemo(
    () => (shown && shown !== presentation ? new Map(shown.slides.map((slide) => [slide.id, slide])) : null),
    [shown, presentation],
  )
  const shownKeyframeId = useKeyframeWorkspace((state) => (keyframes && state.slideId === currentSlideId ? (state.previewKeyframeId ?? state.keyframeId) : null))
  const shownKeyframe = useMemo(() => {
    const slide = shownKeyframeId === null ? undefined : presentation.slides.find(({ id }) => id === currentSlideId)
    const index = slide ? slideKeyframes(slide).findIndex(({ id }) => id === shownKeyframeId) : -1
    return shownKeyframeId === null || index < 0 ? null : { id: shownKeyframeId, index }
  }, [presentation, currentSlideId, shownKeyframeId])
  const followShown = useFollowedEntry(listRef, viewingDerivedId ?? currentSlideId, shownKeyframe, layout, keyframes ? box.height : null)
  const selectSlide = useEditorStore((state) => state.selectSlide)
  const selectAuthored = (slideId: string): void => {
    onSelectAuthored()
    selectSlide(slideId)
  }
  const run = useEditorStore((state) => state.run)
  /*
   * The gap the pointer has opened, by the slide below it. "Between two slides"
   * only means something in a single column — in a grid the page before is
   * beside, not above — and nothing opens while a slide is being dragged.
   */
  const [openGap, setOpenGap] = useState<string | null>(null)
  const dragging = useDndContext().active !== null
  const offersGaps = layout.columns === 1 && !dragging
  /** Ett mellomroms del av denne tilstanden, navngitt etter oppføringen under det. */
  const gap = (id: string) => ({
    id,
    open: openGap === id,
    onOpenChange: (open: boolean) =>
      setOpenGap((current) => (open ? id : current === id ? null : current)),
  })
  /** Siste vanlige slide — den nye siden fra mellomrommet over de avledede kommer etter den. */
  const lastSlide = presentation.slides[presentation.slides.length - 1]
  /*
   * The order the sort works from, kept as the same array for as long as the
   * deck's slides are. Reading the drag context above re-renders the strip every
   * time the dragged slide passes another, and a fresh array each time tells
   * dnd-kit the list itself has changed — which switches the slide-in animation
   * off for every entry that is moving away from its own place. Only the move
   * back would then be animated, and every move has to be.
   */
  const slideIds = useMemo(
    () => presentation.slides.map((slide) => slide.id),
    [presentation.slides],
  )

  /*
   * En slide som slettes med tastaturet, tar fokuset med seg. Når den er borte,
   * får sliden som nå er valgt fokuset, så neste Delete gjelder den. Det skjer
   * én oppgave senere, etter at en eventuell bekreftelsesdialog har gitt fra
   * seg fokuset, og bare når ingenting annet har tatt det.
   */
  const refocusAfterRemoval = useRef(false)
  useEffect(() => {
    if (!refocusAfterRemoval.current) return
    refocusAfterRemoval.current = false
    const timer = window.setTimeout(() => {
      const active = document.activeElement
      if (active && active !== document.body) return
      const currentId = useEditorStore.getState().currentSlideId
      if (!currentId) return
      listRef.current
        ?.querySelector<HTMLElement>(`[data-slide-id="${window.CSS.escape(currentId)}"] .filmstrip__thumb`)
        ?.focus({ preventScroll: true })
    })
    return () => window.clearTimeout(timer)
  }, [slideIds])

  const duplicate = (slideId: string, index: number): void => {
    if (!run('duplicate-slide', (current) => duplicateSlide(current, slideId))) return
    const copy = useEditorStore.getState().presentation?.slides[index + 1]
    if (copy) selectAuthored(copy.id)
  }

  /*
   * Reordering by a position rather than by a gesture. The same command the
   * drag commits, fit-validated for the same reason: moving a slide renumbers
   * citations, which can widen a label on a slide nobody touched.
   *
   * The moved slide is selected and followed afterwards, so the strip scrolls
   * to where the page went instead of leaving the user looking at whatever
   * took its place.
   */
  const move = (slideId: string, index: number, delta: number): void => {
    const target = index + delta
    if (target < 0 || target >= presentation.slides.length) return
    if (!run('reorder-slide', (current) => moveSlide(current, slideId, target, HUMAN_EDIT))) {
      return
    }
    selectAuthored(slideId)
    followShown()
  }

  /** One page's menu: built when it is opened, from the deck as it is then. */
  const menuFor = (slide: Slide, index: number): EntryMenu => {
    const handlers: SlideMenuHandlers = {
      move: (delta) => move(slide.id, index, delta),
      duplicate: () => duplicate(slide.id, index),
      remove: () => onRequestDelete(slide),
      toSandbox: () => onMoveToSandbox(slide.id),
      insertAfter: (kind) => onRequestNewPage({ kind, after: slide.id }),
    }
    return {
      owner: `slide-menu-${slide.id}`,
      title: pageName(slide.kind, index),
      entries: () => slideMenu(presentation, index, handlers).entries,
      /*
       * Menyen gråer ut «Slett» og sier hvorfor når kommandoen ville nektet;
       * en tast har ingen grå knapp å vise, så den sier det samme som melding.
       */
      remove: () => {
        const removal = deleteSlide(presentation, slide.id)
        if (removal.ok) {
          refocusAfterRemoval.current = true
          handlers.remove()
        } else notify.error(describeError(removal.error))
      },
    }
  }

  /*
   * Where «Ny slide» puts the page: right after the slide being worked on.
   * Said under the button, in the strip's own numbering, so the place is known
   * before the button is pressed.
   */
  const placement = placementText(
    presentation.slides,
    insertionIndex(presentation.slides, {}, currentSlideId),
  )

  return (
    <aside
      className="filmstrip"
      data-testid="filmstrip"
      aria-label="Slideoversikt"
      data-overview={overview ? '' : undefined}
    >
      <ThumbRenderScope>
        <div
          className="filmstrip__list"
          data-testid="filmstrip-list"
          ref={listRef}
          style={{
            gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
            gap: STRIP_GAP,
            ['--strip-gap' as string]: `${STRIP_GAP}px`,
          }}
        >
          {/*
            The strategy has to match the shape the entries are actually in.
            `verticalListSortingStrategy` assumes one column and moves the others
            straight up and down past the dragged one; in the overview's grid
            that is the wrong animation and the wrong drop target. `rectSorting`
            makes no such assumption, and the strip is a grid of one column.
          */}
          <SortableContext
            items={slideIds}
            strategy={layout.columns > 1 ? rectSortingStrategy : verticalListSortingStrategy}
          >
            {presentation.slides.map((slide, index) => {
              const active = slide.id === currentSlideId && viewingDerivedId === null
              const drawn = drafts?.get(slide.id) ?? slide
              return (
                <SlideThumb
                  key={slide.id}
                  slide={slide}
                  drawn={drawn}
                  index={index}
                  active={active}
                  width={layout.width}
                  onSelect={() => selectAuthored(slide.id)}
                  menu={menuFor(slide, index)}
                  insert={
                    offersGaps && index > 0 ? (
                      <FilmstripInsert
                        {...gap(slide.id)}
                        onChoose={(kind) => onRequestNewPage({ kind, before: slide.id })}
                      />
                    ) : undefined
                  }
                >
                  {keyframes && active && canHaveKeyframes(slide) && (
                    <KeyframeList slide={slide} drawn={drawn} shownId={shownKeyframeId} width={keyframeWidth(layout.width, overview)} />
                  )}
                </SlideThumb>
              )
            })}
          </SortableContext>

          {/*
            De avledede sidene kommer etter de vanlige, så mellomrommet over den
            første av dem er plassen etter siste vanlige slide — det samme
            mellomrommet, på samme vilkår, som mellom to slides. En ny side som
            settes inn der, er en vanlig side og havner foran alle avledede.
          */}
          {derived.map((page, index) => {
            const isQr = page.kind === 'qr'
            const label = isQr ? 'QR-side' : `Referanseslide ${index + 1}`
            return (
              <div key={page.id} className="filmstrip__slot">
                {offersGaps && index === 0 && lastSlide && (
                  <FilmstripInsert
                    {...gap(page.id)}
                    onChoose={(kind) => onRequestNewPage({ kind, after: lastSlide.id })}
                  />
                )}
                <div
                  className={
                    page.id === viewingDerivedId
                      ? 'filmstrip__item filmstrip__item--active filmstrip__item--derived'
                      : 'filmstrip__item filmstrip__item--derived'
                  }
                  data-testid={isQr ? 'filmstrip-qr' : 'filmstrip-derived'}
                  data-page-id={page.id}
                >
                  <div className="filmstrip__index">
                    <span className="filmstrip__number">{presentation.slides.length + index + 1}</span>
                    <span className="filmstrip__badge">Avledet</span>
                  </div>
                  <button
                    type="button"
                    className="filmstrip__thumb"
                    style={{ width: layout.width, height: (layout.width * SLIDE_HEIGHT) / SLIDE_WIDTH }}
                    onClick={() => onSelectDerived(page.id)}
                    aria-label={label}
                    aria-current={page.id === viewingDerivedId ? 'true' : undefined}
                  >
                    <Thumb width={layout.width}>
                      <PagePicture page={page} />
                    </Thumb>
                  </button>
                  <p className="filmstrip__note">
                    {isQr ? 'Genereres av Del' : 'Genereres fra referansene'}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      </ThumbRenderScope>
      {/*
        The way to a new page. «Ny slide» is what is added most, so it is the
        button; a section and a miniapp are in the menu beside it, under the
        same names and icons the gaps and the slide menu use.
      */}
      <div className="filmstrip__footer">
        <p className="filmstrip__placement" data-testid="new-page-placement">
          Kommer {placement}
        </p>
        <div className="filmstrip__new">
          <button
            type="button"
            className="btn btn--sm filmstrip__new-slide"
            onClick={() => onRequestNewPage({ kind: newSlide.kind })}
            data-testid={`add-${newSlide.id}`}
          >
            <Icon name="plus" size={15} /> {newSlide.label}
          </button>
          <MenuButton
            id="new-page"
            label="Ny inndeling, miniapp eller videoslide"
            title={`Ny side ${placement}`}
            tooltip="Ny inndeling, miniapp eller videoslide"
            icon="chevron-down"
            className="btn--icon menu-button--icon filmstrip__new-more"
            testId="add-page-menu"
            entries={() =>
              newPageEntries((kind) => onRequestNewPage({ kind }), 'add', otherNewPages)
            }
          />
        </div>
      </div>
    </aside>
  )
}
