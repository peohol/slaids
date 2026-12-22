/**
 * The editor.
 *
 * Owns loading, autosave, keyboard shortcuts, drag-and-drop routing, the
 * discrete «choose a target zone» placements, and every dialog. All state
 * changes go through domain commands via the store.
 *
 * It also builds the three big surfaces — the strip, the stage, the inspector —
 * and hands them to a *shell*, which decides only where they go. There are two
 * shells, and exactly one of them is mounted: the roomy three-column layout,
 * and the compact one for a window too small to hold it. See
 * `shell/editorShell.ts` for why that is one at a time rather than two trees
 * with one hidden.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import {
  DndContext,
  DragOverlay,
  closestCenter,
  pointerWithin,
  useSensors,
} from '@dnd-kit/core'
import type { CollisionDetection, DragEndEvent, DragStartEvent } from '@dnd-kit/core'
import {
  addInteractiveSlide,
  addSection,
  addVideoSlide,
  addSlide,
  clearLayoutNode,
  deleteLayoutNode,
  deleteSlide,
  duplicateLayoutNode,
  moveSlide,
  moveSlideToSandbox,
  moveZoneContent,
  moveZoneContentToSandbox,
  placeSandboxItem,
  reorderLayoutNode,
  restoreSandboxSlide,
  setContentKind,
  setPresentationTitle,
  setShareQrPage,
  setSlideHasTitle,
  setZoneContent,
  splitLeaf,
  updateSplit,
  type ContentDisposition,
  type StructuralOutcome,
  setVideoAt,
  videoAt,
  type VideoTarget,
} from '../../domain/commands'
import { HUMAN_EDIT, setSplitWeightsByHand } from '../../domain/commands/manualLayout'
import { createContentOfKind, imagePanelOf } from '../../domain/content'
import { CONTENT_KIND_ICONS, CONTENT_KIND_TONES, contentKindOptions } from './contentKinds'
import { citationLabelsFor } from '../../domain/references'
import { VIDEO_PROVIDERS, providerList } from '../../domain/video'
import { TITLE_NODE_ID, computeSlideGeometry } from '../../domain/geometry'
import {
  deckCharacters,
  deckPages,
  deckProgress,
  deckSectionColors,
  derivedPageNote,
  isDerivedPage,
  showsShareQrPage,
} from '../../domain/pages'
import { canHaveKeyframes } from '../../domain/keyframes/elements'
import { sectionGoverning } from '../../domain/presentation'
import { DEFAULT_PILL_COLOR } from '../../domain/constants'
import {
  breadcrumbLabels,
  cloneSubtreeWithNewIds,
  findLeaf,
  findNode,
  findParent,
  findSplit,
} from '../../domain/layout'
import { repository } from '../../persistence/activeRepository'
import { deleteRecoveryCopy, recoveryOwner } from '../../persistence/recoveryCopy'
import { findRecoveryCopy, type RecoveryFinding } from '../../state/recovery'
import { useSessionStore } from '../../state/session'
import { RecoveryCopyDialog } from './RecoveryCopyDialog'
import { RepositoryNotFoundError } from '../../persistence/repository'
import { leaveWhenSaved, startAutosave } from '../../state/autosave'
import { keepAsCopy } from '../../state/libraryActions'
import { checkForNewVersion } from '../../state/appVersion'
import { isInteractiveRuntimeActive } from '../../state/interactiveRuntime'
import { readPref, writePref } from '../../state/prefs'
import { hasStructuralClipboard } from '../../state/clipboard'
import { useSharingStore, useShareUrl } from '../../state/sharing'
import { useEditorStore, useShownPresentation, type ActiveField } from '../../state/store'
import { notify } from '../../state/toast'
import { useWebFonts } from '../useWebFonts'
import { copyZoneToClipboard, cutZoneToClipboard, pasteClipboardIntoZone } from './zoneClipboard'
import { imageTransferFiles, uploadZoneImage, zoneImageRequest } from './zoneImage'
import type { InteractiveSource } from '../../domain/interactive'
import type { OptimizationScope } from '../../domain/imageOptimization'
import type {
  Axis,
  LayoutTemplate,
  Presentation,
  TitleDoc,
  ZoneContentKind,
} from '../../domain/types'
import { describeError, err, type Result } from '../../domain/result'
import { SlideRenderProvider } from '../slide/SlideRenderContext'
import { deckLogoLayout, geometryForDeck } from '../../domain/logo'
import { ZoneContentView } from '../slide/ZoneContentView'
import { pillTokenStyle } from '../slide/SlideView'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { SaveConflictDialog } from './SaveConflictDialog'
import { ContextMenuHost } from '../components/ContextMenuHost'
import {
  anchorBelow,
  anchorInside,
  useContextMenu,
  type MenuAnchor,
} from '../components/contextMenu'
import {
  canClearZone,
  reorderStepForKey,
  ROOT_REMOVE_REASON,
  ZONE_ACTIONS,
  zoneModeMenu,
  type ZoneMenuHandlers,
} from './contextMenu/zoneMenu'
import { contentModeMenu, type ContentMenuHandlers } from './contextMenu/contentMenu'
import {
  contentTargetAt,
  contentTargetOfSelection,
  type ContentTarget,
  type FieldTarget,
} from './contextMenu/contentTarget'
import { sectionMenu } from './contextMenu/sectionMenu'
import type { TextMenuHandlers } from './contextMenu/textMenu'
import { useActiveEditor } from '../../state/activeEditor'
import { Modal } from '../components/Modal'
import { SectionInspector } from './SectionInspector'
import { SectionStage } from './SectionStage'
import { InteractiveInspector } from './InteractiveInspector'
import { InteractiveStage } from './InteractiveStage'
import { VideoDialog } from './VideoDialog'
import { VideoInspector } from './VideoInspector'
import { VideoStage } from './VideoStage'
import { EditorStage, type StageMenuHit } from './EditorStage'
import { LogoDragScope } from './LogoHandles'
import { Filmstrip } from './Filmstrip'
import { insertionIndex, placementText, withPlacement, type NewPageRequest } from './pageKinds'
import { Inspector } from './Inspector'
import { hasOpenDialog } from '../components/openDialog'
import { InspectorHeader, InspectorPanel } from './InspectorParts'
import { Icon } from '../components/Icon'
import { ReadOnlySlideStage } from './ReadOnlySlideStage'
import { ImageOptimizeModal } from './ImageOptimizeModal'
import { FilesModal } from './FilesModal'
import { ImageUploadModal } from './ImageUploadModal'
import { IdeasWindow } from './IdeasWindow'
import { NewInteractiveModal } from './NewInteractiveModal'
import { NewSectionModal } from './NewSectionModal'
import { ReferenceModal } from './ReferenceModal'
import { SandboxWindow } from './SandboxWindow'
import { SplitModal, type SplitModalResult } from './SplitModal'
import { defaultSplitAxis, splitCheck, type SplitCheck } from './splitDraft'
import { ShortcutsModal } from './ShortcutsModal'
import { editorShortcutFor, splitAxisFor } from './editorShortcuts'
import { AutocorrectModal } from './AutocorrectModal'
import { TemplateModal } from './TemplateModal'
import { TextToolbar } from './TextToolbar'
import { depositIsWaiting } from '../../domain/imageDeposit'
import { ImageBriefModal } from './ImageBriefModal'
import { ImageDepositIntroModal } from './ImageDepositIntroModal'
import { ImageDepositModal } from './ImageDepositModal'
import { ThemeWorkspace } from './theme/ThemeWorkspace'
import { ThemeWorkspaceScope, useLeaveTheme } from './theme/themeWorkspaceContext'
import { useThemeWorkspace } from './theme/themeWorkspaceStore'
import { ElementsPanel } from './keyframes/ElementsPanel'
import { KeyframesStage } from './keyframes/KeyframesStage'
import { arrivalKeyframe, neighbouringKeyframe } from './keyframes/filmstrip/keyframeNavigation'
import { useKeyframeWorkspace } from './keyframes/keyframeWorkspaceStore'
import { useKeyframeSync } from './keyframes/useKeyframeEditing'
import { StepsStage } from './steps/StepsStage'
import { useStepsWorkspace } from './steps/stepsWorkspaceStore'
import { PresentView } from '../present/PresentView'
import { useSurfacePointerSensor } from './dragActivation'
import type { ZoneAction } from './ZoneOverlay'
import { useWorkspace } from '../workspace/WorkspaceContext'
import { CompactEditorShell } from './shell/CompactEditorShell'
import { DesktopEditorShell } from './shell/DesktopEditorShell'
import type { CompactPanel, EditorShellProps } from './shell/editorShell'
import {
  PLACEMENT_PROMPT,
  placementTargets,
  type Placement,
  type PlacementSource,
} from './placement'
import {
  activeFieldFor,
  firstFieldIn,
  isZoneTextField,
  sameField,
  type CaretRequest,
  type TextTargetEntry,
} from './textTarget'
import { focusFieldRect, isZoneField, liveFocus, type StageFocus } from './stageFocus'
import { NO_ZOOM, isZoomed, type StageZoom } from './stageView'
import { themeFontStacks } from '../../domain/fonts'

/**
 * Where the pointer is beats where the boxes overlap.
 *
 * Asking what is under the pointer first is what makes a drop land where it
 * looks like it will; the geometric fallback covers keyboard dragging and
 * pointers outside every droppable.
 */
const dropTargetUnderPointer: CollisionDetection = (args) => {
  const pointer = pointerWithin(args)
  return pointer.length > 0 ? pointer : closestCenter(args)
}

/*
 * A wheel tick smaller than this is trackpad noise, not an intentional
 * scroll — without a deadzone the faint inertia at the end of a gesture would
 * read as another step.
 */
const WHEEL_STEP_DEADZONE = 4

/*
 * One scroll gesture, one slide. A trackpad or a fast wheel fires many events
 * for a single motion, so the deck would otherwise fly past several slides on
 * one swipe instead of moving the one the arrow keys would.
 *
 * What ends a gesture is the quiet after it, not a stopwatch started at the
 * last step: a flick keeps sending events for as long as its momentum lasts,
 * and any fixed cooldown short enough to feel responsive is shorter than that
 * momentum — so the tail of one swipe would step the deck again, and again.
 * Every event instead pushes the end of the gesture ahead of itself, and only
 * an event arriving into silence steps. A wheel turned notch by notch has that
 * silence between the notches, so deliberate stepping still steps.
 */
const WHEEL_GESTURE_GAP_MS = 150

/**
 * Where the deck's picture errand is: explaining itself, handing over the
 * brief, taking the files back, or nowhere — the ordinary editor.
 */
type ImageStep = null | 'intro' | 'brief' | 'deposit'

interface EditorViewProps {
  presentationId: string
  onClose: () => void
  /**
   * Bytt til en annen presentasjon i editoren: kopien brukerens endringer ble
   * lagret som, da presentasjonen var endret et annet sted (`SaveConflictDialog`).
   */
  onOpen: (id: string) => void
  /** Åpne temaflaten straks dekket er lastet: et nettopp opprettet dekk (§ 15.1). */
  openThemeOnLoad?: boolean
  /**
   * Appen fortsetter der brukeren sist var (§ 21, «Arbeidsposisjon»): åpne på
   * denne sliden, og gå stille til biblioteket hvis presentasjonen ikke lenger
   * finnes, i stedet for å vise en feil for noe brukeren ikke ba om nå.
   */
  resumeAt?: { slideId: string | null }
}

/**
 * Editoren, med temaflatens felles tilstand rundt seg. `ThemeWorkspaceScope`
 * står utenfor alt editoren kan bytte bort – skallene og presentasjonsmodus –
 * så en malendring som pågår (og det den venter på), overlever en
 * presentasjon midt i redigeringen.
 */
export function EditorView(props: EditorViewProps) {
  return (
    <ThemeWorkspaceScope>
      <EditorSurface {...props} />
    </ThemeWorkspaceScope>
  )
}

function EditorSurface({ presentationId, onClose, onOpen, openThemeOnLoad = false, resumeAt }: EditorViewProps) {
  const presentation = useEditorStore((state) => state.presentation)
  /**
   * Dokumentet slik lerretet tegner det: med et utkast, om et er i gang (en
   * gradient som dras). Bare scenen og fargene sidene tegnes i, leser det –
   * inspektøren og alt som endrer, ser dokumentet slik det er lagret.
   */
  const shown = useShownPresentation()
  const loading = useEditorStore((state) => state.loading)
  const loadError = useEditorStore((state) => state.loadError)
  const selectedNodeId = useEditorStore((state) => state.selectedNodeId)
  const currentSlideId = useEditorStore((state) => state.currentSlideId)
  /*
   * Scenen viser nøkkelbildet eller presentasjonstrinnet mens bunnflaten står
   * utfoldet på dem (§ 24.1 I, § 24.2 J). Sammenfoldet, eller bare kikket fram
   * av pekeren, er det vanlig redigering med alt innhold.
   */
  const unfoldedSurface = useThemeWorkspace((state) => (state.open && !state.collapsed && !state.peeking ? state.surface : null))
  const setPresentation = useEditorStore((state) => state.setPresentation)
  const setLoading = useEditorStore((state) => state.setLoading)
  const setLoadError = useEditorStore((state) => state.setLoadError)
  const mode = useEditorStore((state) => state.mode)
  const setMode = useEditorStore((state) => state.setMode)
  const toggleMode = useEditorStore((state) => state.toggleMode)
  const run = useEditorStore((state) => state.run)
  const runStructural = useEditorStore((state) => state.runStructural)
  const depositBreak = useEditorStore((state) => state.pendingDepositBreak)
  const confirmDepositBreak = useEditorStore((state) => state.confirmDepositBreak)
  const cancelDepositBreak = useEditorStore((state) => state.cancelDepositBreak)
  const undo = useEditorStore((state) => state.undo)
  const redo = useEditorStore((state) => state.redo)
  const openContextMenu = useContextMenu((state) => state.open)

  const [splitOpen, setSplitOpen] = useState(false)
  /** Which new-page dialog is open, and where its page goes. */
  const [newPage, setNewPageDialog] = useState<NewPageRequest | null>(null)
  const closeNewPage = (open: boolean): void => {
    if (!open) setNewPageDialog(null)
  }
  const [referencesOpen, setReferencesOpen] = useState(false)
  /** Reference to scroll to and highlight when the list is opened from a pill. */
  const [focusedReference, setFocusedReference] = useState<string | null>(null)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  /**
   * Where the deck's picture errand is on screen, as one value.
   *
   * A deck waiting for its pictures walks one path — it explains itself, hands
   * over the brief, then takes the files — and the steps replace each other
   * rather than stack. Three booleans would allow two of them at once, which is
   * a state with no meaning; `null` is the ordinary editor.
   */
  const [imageStep, setImageStep] = useState<ImageStep>(null)
  /** En nødkopi fra sist presentasjonen var åpen, som venter på brukerens valg. */
  const [recovery, setRecovery] = useState<RecoveryFinding | null>(null)
  /**
   * The image dialog, and whether it still has a question to ask.
   *
   * `'zone'` is a press on an empty picture panel: the user has pointed at
   * where the picture goes, so the dialog does not offer the text field.
   */
  const [imageOpen, setImageOpen] = useState<false | 'ask' | 'zone'>(false)
  /**
   * Videodialogen for en eksisterende video: en sone eller en videoslide. En ny
   * videoslide spør gjennom `newPage`, som de andre nye sidene.
   */
  const [videoTarget, setVideoTarget] = useState<VideoTarget | null>(null)
  /** The picture optimiser, and which files it is about. `null` while closed. */
  const [optimizeScope, setOptimizeScope] = useState<OptimizationScope | null>(null)
  const [filesOpen, setFilesOpen] = useState(false)
  const [ideasOpen, setIdeasOpen] = useState(() => readPref('ideasOpen', false))
  const [sandboxOpen, setSandboxOpen] = useState(() => readPref('sandboxOpen', false))
  const toggleSandbox = useCallback(() => setSandboxOpen((open) => !open), [])
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [presenting, setPresenting] = useState(false)
  const [dragItemId, setDragItemId] = useState<string | null>(null)
  const [derivedView, setDerivedView] = useState<{ id: string; from: string } | null>(null)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [autocorrectOpen, setAutocorrectOpen] = useState(false)
  /** Titles removed in this session, so toggling the zone back on restores the text. */
  const removedTitles = useRef(new Map<string, TitleDoc>())
  const [dropTargets, setDropTargets] = useState<ReadonlySet<string>>(() => new Set())
  const autosaveRef = useRef<ReturnType<typeof startAutosave> | null>(null)
  const [leaving, setLeaving] = useState(false)
  /**
   * Content waiting for a zone to be pressed, or `null`.
   *
   * The discrete half of every content drag — see `placement.ts`. It is UI
   * state and nothing else: what finally happens is the same domain command a
   * drop runs.
   */
  const [placement, setPlacement] = useState<Placement | null>(null)
  /**
   * The one field filling the compact stage, or `null` for the whole page —
   * the two states of `stageFocus.ts`.
   *
   * Held here for the same reason the panel choice is: a rotation that crosses
   * the compact threshold swaps the shell, and a state the shell was holding
   * would go with it. Read through `liveFocus`, never directly, so it cannot
   * outlive the field it is about.
   */
  const [stageFocus, setStageFocus] = useState<StageFocus | null>(null)
  /**
   * Feltet som skal ta markøren når teksten det ble skrevet i, har flyttet til
   * en ny sone (se `splitTypedZone`), og på hvilken side det gjelder.
   *
   * Leses gjennom `liveCaretRequest` nedenfor og slippes så snart feltet har
   * fått markøren, siden blar eller modusen byttes – ellers kunne et felt som
   * tegnes på nytt senere, ta markøren fra noe annet.
   */
  const [caretRequest, setCaretRequest] = useState<{ slideId: string; field: CaretRequest } | null>(null)
  const activeField = useEditorStore((state) => state.activeField)
  /**
   * The pinch on the stage, and which step of the ladder it belongs to.
   *
   * Kept beside a key rather than reset by an effect: a magnification of one
   * zone means nothing on the next slide, so a zoom whose key no longer matches
   * simply is not the current one. Stated in slide coordinates, so rotating the
   * phone or opening a panel keeps looking at the same part of the page.
   */
  const [stageZoom, setStageZoom] = useState<{ key: string; zoom: StageZoom }>(() => ({
    key: '',
    zoom: NO_ZOOM,
  }))

  /*
   * How much room there is and how precisely it can be pointed at. Two facts
   * about the browser window; neither is ever written to the document.
   *
   * Read before the state that depends on it: the panel below decides its very
   * first value from the shape the session started in.
   */
  const workspace = useWorkspace()
  const compact = workspace.compact

  /**
   * The compact surface the user last opened.
   *
   * Held here rather than in the shell that draws it: rotating a tablet across
   * the compact threshold swaps which shell is mounted, and a choice the shell
   * was holding would go with it. The first value is the shape the session
   * started in — upright, the text below the preview is the work; on its side
   * the slide is, and nothing opens until it is asked for.
   */
  const [compactPanel, setCompactPanel] = useState<CompactPanel | null>(() =>
    // Et nytt dekk åpner i temaflaten, og den er den ene store flaten da.
    workspace.compact && workspace.orientation === 'portrait' && !openThemeOnLoad ? 'content' : null,
  )

  /* -------------------------------------------------------------- *
   * Loading and autosave
   * -------------------------------------------------------------- */

  /**
   * Et dokument som nettopp er lest, tatt i bruk: ved åpning, og når brukeren
   * etter en lagringskonflikt velger den nyeste versjonen.
   */
  const openLoaded = useCallback(
    (loaded: Presentation, openTheme: boolean, slideId?: string | null) => {
      setPresentation(loaded, slideId)
      setLoading(false)
      // Temaflaten står alltid nederst, sammenfoldet; et nettopp opprettet
      // dekk åpner med den foldet ut (§ 15.1, § 15.6 A).
      useThemeWorkspace.getState().attach(loaded, openTheme)
      /*
       * A deck that is waiting for its pictures says so as it opens.
       *
       * Here rather than in an effect on the document, because this is the
       * act of opening — the one moment the question belongs to. Declining is
       * not a decision, so the deck asks again next time it is opened, and it
       * stops asking the moment the pictures are in, which is the only thing
       * that actually settles it.
       */
      if (depositIsWaiting(loaded)) setImageStep('intro')
    },
    [setLoading, setPresentation],
  )

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    // Nødkopien leses før dokumentet vises, så ingen endring rekker å erstatte
    // den før brukeren har valgt hva som skal skje med den.
    const owner = recoveryOwner(useSessionStore.getState().userId)
    repository
      .loadPresentation(presentationId)
      .then(async (loaded) => ({ loaded, finding: await findRecoveryCopy(owner, loaded) }))
      .then(({ loaded, finding }) => {
        if (cancelled) return
        openLoaded(loaded, openThemeOnLoad, resumeAt?.slideId)
        setRecovery(finding)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setLoading(false)
        if (resumeAt && error instanceof RepositoryNotFoundError) {
          notify.info('Presentasjonen du sist hadde åpen, finnes ikke lenger.')
          onClose()
          return
        }
        setLoadError(error instanceof Error ? error.message : 'Kunne ikke åpne presentasjonen.')
        // Typisk et nyere format enn fanen kjenner: da er en ny versjon ute, og
        // varselet tilbyr å laste inn på nytt (sak #261).
        void checkForNewVersion()
      })
    return () => {
      cancelled = true
    }
  }, [presentationId, openThemeOnLoad, resumeAt, onClose, openLoaded, setLoadError, setLoading])

  // Temaflaten hører til denne editoren: den følger ikke med ut i biblioteket.
  useEffect(() => () => useThemeWorkspace.getState().detach(), [])

  /**
   * How many pictures the deck is still waiting for, or 0.
   *
   * `depositIsWaiting` rather than «has a deposit»: a deck whose zones have all
   * been filled by hand is finished, and offering to fill them again would be
   * offering to redo somebody's work.
   */
  const depositCount = useMemo(
    () =>
      presentation && depositIsWaiting(presentation)
        ? (presentation.imageDeposit?.expectedCount ?? 0)
        : 0,
    [presentation],
  )

  useEffect(() => {
    const controller = startAutosave(
      repository,
      undefined,
      recoveryOwner(useSessionStore.getState().userId),
    )
    autosaveRef.current = controller
    // Når samme bruker har logget inn igjen over editoren (`AuthGate`), lagres
    // det som ventet mens innloggingen var borte.
    const unsubscribeSession = useSessionStore.subscribe((state, previous) => {
      // Bare for samme bruker: en annen som logger inn, skal aldri få lagret den
      // forriges dokument med sin økt (porten tømmer da alt fra den forrige).
      if (previous.status === 'expired' && state.status === 'signed-in' && state.userId === previous.userId) {
        void controller.flush()
      }
    })
    return () => {
      // No flush here. Leaving through the toolbar is what guarantees the last
      // change is stored, and a second flush from unmount could only race it —
      // by the time this runs the editor is gone and a failure would have
      // nowhere to report to. Closing the tab is still covered by the
      // controller's own pagehide and visibility handlers.
      unsubscribeSession()
      controller.stop()
      autosaveRef.current = null
    }
  }, [])

  /** Gjenopprett nødkopien: en vanlig endring, som autosave lagrer. */
  const restoreRecovery = useCallback(() => {
    if (recovery) {
      // Kopiene slettes først når denne editoren har lagret endringene.
      autosaveRef.current?.inheritRecoveryCopies(recovery.copies)
      useEditorStore.getState().replaceDocument(recovery.copy.document)
    }
    setRecovery(null)
  }, [recovery])

  const discardRecovery = useCallback(async () => {
    if (recovery) await Promise.all(recovery.copies.map((copy) => deleteRecoveryCopy(copy)))
    setRecovery(null)
  }, [recovery])

  /*
   * En nødkopi som ikke bygger på det som er lagret nå, er en lagringskonflikt
   * som ble oppdaget ved åpning: samme valg som når autosave får en. Den
   * lagrede versjonen er allerede den som vises, så «Åpne nyeste versjon»
   * bare forkaster kopien.
   */
  const keepRecoveryAsCopy = useCallback(async () => {
    if (!recovery) return
    const copy = await keepAsCopy(recovery.copy.document)
    await discardRecovery()
    notify.success(`Endringene dine er lagret som «${copy.title}». Den andre versjonen er uendret.`)
    onOpen(copy.id)
  }, [discardRecovery, onOpen, recovery])

  /* -------------------------------------------------------------- *
   * Sharing
   *
   * Deliberately not part of the presentation: it is a fact about the stored
   * row, not about the document, so it is not undoable, not autosaved, and not
   * carried along by a duplicate or a `.slaids` export.
   * -------------------------------------------------------------- */

  const shareUrl = useShareUrl()
  const loadShareState = useSharingStore((state) => state.load)
  const resetShareState = useSharingStore((state) => state.reset)

  useEffect(() => {
    void loadShareState(presentationId)
    return () => resetShareState()
  }, [presentationId, loadShareState, resetShareState])

  /**
   * Publishing is a save point of its own.
   *
   * The audience should see the last version the author saved, so the pending
   * autosave is drained first and nothing is published if that write does not
   * land — the store says so and the toggle stays off. Both directions are
   * guarded against a second press while one is in flight.
   */
  const toggleShare = useCallback(() => {
    const state = useSharingStore.getState()
    if (state.busy || state.status !== 'ready') return
    if (state.shared) {
      void state.disable()
      return
    }
    void state.enable(() => {
      const controller = autosaveRef.current
      return controller ? controller.flush() : Promise.resolve(true)
    })
  }, [])

  /** QR-kodesiden på slutten av den delte presentasjonen, av eller på. */
  const toggleShareQrPage = useCallback(() => {
    run('share-qr-page', (current) => setShareQrPage(current, !showsShareQrPage(current)))
  }, [run])

  const conflicted = useEditorStore((state) => state.saveStatus === 'conflict')
  /**
   * Brukeren har valgt «Ikke nå» for å rette opp først. «Tilbake» gir valget
   * igjen (`handleBack`). Konflikten løses bare gjennom valget, og det står da
   * framme, så utsettelsen varer aldri lenger enn konflikten.
   */
  const [conflictDeferred, setConflictDeferred] = useState(false)
  /**
   * Going back is a save point: the pending snapshot lives only in the autosave
   * controller, which stops retrying the moment this view unmounts. So the
   * editor stays open until the write lands, and the save error already on
   * screen explains why. Pressing again tries once more.
   */
  const leaveTheme = useLeaveTheme()
  const handleBack = useCallback((): void => {
    // Ved en lagringskonflikt er det valget som slipper ut; se nedenfor.
    if (useEditorStore.getState().saveStatus === 'conflict') {
      setConflictDeferred(false)
      return
    }
    // En malendring som pågår, avsluttes først (lagres i malen eller settes
    // tilbake), slik som når temaflaten lukkes; ellers går editoren rett ut.
    leaveTheme(() => {
      setLeaving(true)
      void leaveWhenSaved(autosaveRef.current, onClose).then((saved) => {
        if (!saved) setLeaving(false)
      })
    })
  }, [leaveTheme, onClose])

  useEffect(() => {
    return () => {
      useEditorStore.getState().setPresentation(null)
    }
  }, [])

  /*
   * Lagringskonflikt: presentasjonen er endret eller slettet et annet sted, og
   * autosave har sluttet å skrive (`saveStatus` `conflict`). Begge valgene
   * leser eller skriver først og glemmer endringene først når det har lyktes,
   * så en feil underveis lar brukeren velge på nytt uten at noe er tapt.
   */
  const keepConflictAsCopy = useCallback(async () => {
    const store = useEditorStore.getState()
    // Et angre som venter på siden sin, er også en endring brukeren har gjort.
    store.settleHistory()
    const mine = useEditorStore.getState().presentation
    if (!mine) return
    const copy = await keepAsCopy(mine)
    autosaveRef.current?.discard()
    notify.success(`Endringene dine er lagret som «${copy.title}». Den andre versjonen er uendret.`)
    onOpen(copy.id)
  }, [onOpen])
  const openLatestAfterConflict = useCallback(async () => {
    const latest = await repository.loadPresentation(presentationId).catch((error: unknown) => {
      if (!(error instanceof RepositoryNotFoundError)) throw error
      throw new Error(
        'Presentasjonen er slettet et annet sted og kan ikke åpnes. Behold endringene dine som en kopi i stedet.',
        { cause: error },
      )
    })
    autosaveRef.current?.discard()
    // Samme side som brukeren sto på, så lenge den finnes i den nyeste
    // versjonen; ellers åpner den der en presentasjon ellers åpner.
    openLoaded(latest, false, useEditorStore.getState().currentSlideId)
    // Delingen kan også være endret et annet sted.
    void loadShareState(presentationId)
  }, [loadShareState, openLoaded, presentationId])

  useEffect(() => {
    writePref('ideasOpen', ideasOpen)
  }, [ideasOpen])

  useEffect(() => {
    writePref('sandboxOpen', sandboxOpen)
  }, [sandboxOpen])


  const slide = useMemo(
    () => presentation?.slides.find((entry) => entry.id === currentSlideId) ?? null,
    [presentation, currentSlideId],
  )
  /*
   * The three kinds, named once.
   *
   * Everything about zones — the selection, the overlay, the zone tools, the
   * clipboard, the sandbox drop targets — is about a slide that has them,
   * everything about pills and section colours is about a section, and a
   * miniapp's name and file are an interactive slide's. Deriving all three
   * here means the rest of the view says which it means instead of re-testing
   * `slide.kind` at every use.
   */
  const contentSlide = slide?.kind === 'content' ? slide : null
  const section = slide?.kind === 'section' ? slide : null
  const interactive = slide?.kind === 'interactive' ? slide : null
  const videoPage = slide?.kind === 'video' ? slide : null
  /** The accent in force here — for chrome drawn outside the slide's own box. */
  const currentAccent =
    presentation && currentSlideId
      ? sectionGoverning(presentation, currentSlideId).accentColor
      : DEFAULT_PILL_COLOR

  /**
   * The generated pages, derived on every render rather than stored: the
   * reference slides always match the citations, and the QR page is there for
   * exactly as long as the share link is. Both are read-only in the editor —
   * turning `Del` off makes the QR page disappear by itself, because nothing
   * ever put it in `presentation.slides`.
   */
  /*
   * Pagineres fra det viste dekket (`shown`): et utkast fra temaflaten eller
   * «Opprinnelig» flytter logo og fremdriftsstripe, og referansesidene må
   * brytes med den samme geometrien scenen tegner. Uten utkast er `shown`
   * dokumentet selv. Kommandoene leser fortsatt det lagrede dokumentet.
   */
  const pages = useMemo(
    () => (shown ? deckPages(shown, { shareUrl }) : []),
    [shown, shareUrl],
  )
  const derived = useMemo(() => pages.filter(isDerivedPage), [pages])

  /**
   * Web fonts are loaded and waited for.
   *
   * A presentation that already uses a web font renders with the fallback for
   * the first frames and swaps when the real faces arrive. Text that no longer
   * fits at normal size after the swap is drawn smaller and marked, like any
   * other text that does not fit (`ZoneFitBox`, `titleFit.ts`), so there is
   * nothing to warn about — only a font that could not be loaded at all.
   *
   * Klar betyr klar for tegnene det viste dekket tegner, også på de avledede
   * sidene (`deckCharacters`): et nytt tegn lastes, og til det er lastet, er
   * skriftene ikke klare.
   */
  const themeFonts = useMemo(() => (shown ? themeFontStacks(shown.theme) : []), [shown])
  const deckText = useMemo(() => (shown ? deckCharacters(shown, pages) : ''), [shown, pages])
  const { state: fontState, failed: failedFonts } = useWebFonts(themeFonts, deckText)
  const warnedFonts = useRef('')
  useEffect(() => {
    // Én advarsel per skriftvalg, ikke én for hvert nytt tegn som skrives.
    const fonts = themeFonts.join('|')
    if (fontState === 'ready') warnedFonts.current = ''
    if (fontState !== 'failed' || warnedFonts.current === fonts) return
    warnedFonts.current = fonts
    notify.warning(`Fonten «${failedFonts.join('», «')}» kunne ikke lastes. Slidene vises med reservefonten.`)
  }, [fontState, failedFonts, themeFonts])
  /**
   * The editor draws the same progress indicator the audience sees, on the
   * stage and on every thumbnail — a deck being edited is a deck, and the strip
   * it takes is reserved on every slide whether or not anyone is watching.
   */
  const progress = useMemo(
    () => deckProgress(pages),
    [pages],
  )
  /**
   * Which colours each page inherits, from the section that governs it.
   *
   * Derived from the same page list the indicator is, and for the same reason:
   * it is a fact about the deck rather than about any one page, and every
   * renderer under the provider reads it instead of counting backwards for
   * itself.
   */
  const sectionColors = useMemo(() => deckSectionColors(pages), [pages])
  /** Den viste siden slik scenen tegner den, med utkastet – eller siden selv. */
  const shownSlide = useMemo(
    () => (shown === presentation ? slide : (shown?.slides.find((entry) => entry.id === slide?.id) ?? slide)),
    [shown, presentation, slide],
  )
  // Logoen tegnes etter det viste temaet, som stripen og sonene: et utkast kan endre hvor høy den får være.
  const logo = useMemo(() => (shown ? deckLogoLayout(shown) : null), [shown])

  /**
   * Derived by construction rather than synchronised. Selecting an authored
   * slide clears the view outright; remembering which slide it was opened from
   * additionally closes it when the selection moves for some other reason —
   * an undo, or the slide it belonged to being deleted.
   */
  const viewedDerivedPage =
    derivedView && derivedView.from === currentSlideId
      ? (derived.find((entry) => entry.id === derivedView.id) ?? null)
      : null

  /**
   * Scenen viser presentasjonstrinnene bare på en vanlig innholdsslide, aldri
   * på en avledet side eller en slide med nøkkelbilder. Avspillingen eier tastaturet bare så lenge den scenen
   * faktisk vises. Folder personen sammen flaten, bytter til «Tema» eller går
   * til en avledet side, stopper avspillingen.
   */
  const showStepsStage = unfoldedSurface === 'steps' && contentSlide !== null && !contentSlide.keyframes && viewedDerivedPage === null
  const storedStepsPlaying = useStepsWorkspace((state) => state.playing)
  const stepsPlaying = storedStepsPlaying && showStepsStage
  useEffect(() => {
    if (storedStepsPlaying && !showStepsStage) useStepsWorkspace.getState().setPlaying(false)
  }, [storedStepsPlaying, showStepsStage])

  /**
   * Scenen viser det valgte nøkkelbildet. Skal noe plasseres i en sone, viser
   * den sonene så lenge. Forhåndsvisningen stopper når scenen ikke lenger
   * vises, eller presentasjonen begynner.
   */
  const canShowKeyframes =
    slide !== null && canHaveKeyframes(slide) && viewedDerivedPage === null && placement?.slideId !== currentSlideId
  const showKeyframesStage = unfoldedSurface === 'keyframes' && canShowKeyframes
  /**
   * På en liten skjerm er det plass til slideoversikten eller flaten, ikke
   * begge. Der viser oversikten nøkkelbildene så lenge flaten er stilt på dem,
   * og et trykk på ett åpner den.
   */
  const compactKeyframes = useThemeWorkspace((state) => compact && state.surface === 'keyframes') && canShowKeyframes
  useKeyframeSync(viewedDerivedPage ? null : currentSlideId)
  const keyframePreview = useKeyframeWorkspace((state) => state.preview !== null)
  const keyframesPlaying = keyframePreview && showKeyframesStage && !presenting
  useEffect(() => {
    if (keyframePreview && !keyframesPlaying) useKeyframeWorkspace.getState().stop()
  }, [keyframePreview, keyframesPlaying])
  /** Scenen viser den redigerbare sliden, så det som gjelder sonene på den, virker. */
  const zonesOnStage = viewedDerivedPage === null && !showKeyframesStage

  const citationLabels = useMemo(
    () => (presentation ? citationLabelsFor(presentation) : { numbering: new Map<string, number>() }),
    [presentation],
  )

  const selectedNode =
    contentSlide && selectedNodeId ? findNode(contentSlide.root, selectedNodeId) : null
  const selectedLeaf =
    contentSlide && selectedNodeId ? findLeaf(contentSlide.root, selectedNodeId) : null
  const geometry =
    contentSlide && presentation
      ? computeSlideGeometry(contentSlide, geometryForDeck(presentation))
      : null
  const selectedRect = geometry && selectedNodeId ? geometry.rects.get(selectedNodeId) : undefined
  const quickSplitAxis = selectedRect ? defaultSplitAxis(selectedRect) : null
  /**
   * The content kinds as they stand for the selected zone.
   *
   * Built once and handed to every surface that offers them — the toolbar, the
   * zone menu and the compact tools panel — so «what fits here» is asked of the
   * domain in one place. The picker drawn *inside* an empty zone asks for its
   * own zone rather than the selected one, which is the same rule about a
   * different rectangle.
   */
  const selectionKindOptions = useMemo(
    () => contentKindOptions(selectedRect ?? null, presentation?.theme, selectedLeaf?.content ?? null),
    [presentation?.theme, selectedLeaf?.content, selectedRect],
  )

  /* -------------------------------------------------------------- *
   * Commands
   * -------------------------------------------------------------- */

  /**
   * Put fresh content of this kind into an empty zone, and go where it leads.
   *
   * The one way an empty zone is filled, whichever control asked — the picker
   * drawn in the zone, the inspector, the toolbar menu — so that what follows
   * is the same from all three. What follows for a picture is the upload
   * dialog: a new picture panel has no file, and the only thing anyone does
   * with an empty panel is choose one, so asking for a click on the panel first
   * was a step that led nowhere else. The dialog opens in `'zone'` mode for the
   * reason a press on the panel does — the user has already pointed at where
   * the picture goes — and cancelling it leaves the empty panel, exactly as
   * cancelling after that press did.
   */
  const addContentTo = useCallback(
    (nodeId: string, kind: ZoneContentKind, { keepMode = false }: { keepMode?: boolean } = {}) => {
      if (!contentSlide) return
      const content = createContentOfKind(kind)
      /*
       * En video legges ikke inn før den er valgt: dialogen holder målet til
       * seeren bekrefter, og da er det én endring (`setZoneVideo`, som også
       * lager videosonen). Avbrutt er ingen. Om sonen i det hele tatt kan ha en
       * video, prøves her uten å endre noe, så et nei kommer før dialogen.
       */
      if (content.kind === 'video') {
        const current = useEditorStore.getState().presentation
        const probe = current
          ? setZoneContent(current, { slideId: contentSlide.id, nodeId, content, ...HUMAN_EDIT })
          : null
        if (probe && !probe.ok) {
          notify.error(describeError(probe.error))
          return
        }
        useEditorStore.getState().selectNode(nodeId)
        if (!compact && !keepMode) setMode('content')
        setVideoTarget({ kind: 'zone', slideId: contentSlide.id, nodeId })
        return
      }
      const placed = runStructural('content-add', (current) =>
        setZoneContent(current, {
          slideId: contentSlide.id,
          nodeId,
          content,
          ...HUMAN_EDIT,
        }),
      )
      useEditorStore.getState().selectNode(nodeId)
      /*
       * On a roomy workspace, filling a zone is an invitation to type in it,
       * so the editor goes where the caret will be. On a compact one the stage
       * is never typed on — the text is opened on its own surface — and the
       * zone panel the content was added from is still the panel on screen, so
       * dropping out of zone mode would take the outlines away from under it.
       * And a context menu never changes the mode at all: it acts on the zone
       * it was opened on, in the mode it was opened in.
       */
      if (!compact && !keepMode) setMode('content')
      if (placed && imagePanelOf(content)) setImageOpen('zone')
    },
    [compact, contentSlide, runStructural, setMode],
  )

  /**
   * Give a zone content of this kind: fresh content in an empty one, the same
   * content converted in a full one.
   */
  const applyContentKindTo = useCallback(
    (nodeId: string, kind: ZoneContentKind) => {
      if (!contentSlide) return
      const leaf = findLeaf(contentSlide.root, nodeId)
      if (!leaf) {
        notify.error('Velg en bladsone for å legge inn innhold.')
        return
      }
      if (leaf.content) {
        run('content-kind', (current) =>
          setContentKind(current, {
            slideId: contentSlide.id,
            nodeId,
            kind,
            ...HUMAN_EDIT,
          }),
        )
        return
      }
      addContentTo(nodeId, kind)
    },
    [addContentTo, contentSlide, run],
  )

  const applyContentKind = useCallback(
    (kind: ZoneContentKind) => {
      if (selectedNodeId) applyContentKindTo(selectedNodeId, kind)
    },
    [applyContentKindTo, selectedNodeId],
  )

  /**
   * The command the split dialog's proposal stands for — `updateSplit` on a
   * split, `splitLeaf` on a leaf — with the editor's fit checks. One builder
   * for both the dialog's dry run and «Bruk», so what the dialog warns about
   * is what «Bruk» then does.
   *
   * A proposal that keeps the split's direction and its zones and changes only
   * the ratio is a resize by hand, as the same ratio picked from the zone menu
   * is (`setWeights` below). En ny retning eller et annet antall soner er en ny
   * struktur, men også den er en persons valg: innhold som ikke lenger får
   * plass i normal størrelse, blir i sonen sin og tegnes mindre (`HUMAN_EDIT`).
   */
  const splitCommand = useCallback(
    (result: SplitModalResult) =>
      (current: Presentation): Result<StructuralOutcome> => {
        if (!contentSlide || !selectedNodeId) return err('NODE_NOT_FOUND', 'Fant ikke sonen.')
        if (
          selectedNode?.kind === 'split' &&
          result.axis === selectedNode.axis &&
          result.weights.length === selectedNode.children.length
        ) {
          return setSplitWeightsByHand(current, {
            slideId: contentSlide.id,
            nodeId: selectedNodeId,
            weights: result.weights,
          })
        }
        return selectedNode?.kind === 'split'
          ? updateSplit(current, {
              slideId: contentSlide.id,
              nodeId: selectedNodeId,
              axis: result.axis,
              weights: result.weights,
              childCount: result.weights.length,
              removedDisposition: result.removedDisposition,
              ...HUMAN_EDIT,
            })
          : splitLeaf(current, {
              slideId: contentSlide.id,
              nodeId: selectedNodeId,
              axis: result.axis,
              weights: result.weights,
              contentTargetIndex: result.contentTargetIndex,
              ...HUMAN_EDIT,
            })
      },
    [contentSlide, selectedNode, selectedNodeId],
  )

  const checkSplit = useCallback(
    (result: SplitModalResult): SplitCheck => {
      const current = useEditorStore.getState().presentation
      const children = selectedNode?.kind === 'split' ? selectedNode.children : []
      if (!current) return { ok: false, message: 'Fant ikke presentasjonen.', zones: [] }
      return splitCheck(splitCommand(result)(current), children)
    },
    [selectedNode, splitCommand],
  )

  const handleSplitApply = useCallback(
    (result: SplitModalResult): string | null => {
      let refusal: string | null = null
      const ok = runStructural(selectedNode?.kind === 'split' ? 'update-split' : 'split-leaf', (current) => {
        const outcome = splitCommand(result)(current)
        if (!outcome.ok) refusal = describeError(outcome.error)
        return outcome
      })
      if (ok) setSplitOpen(false)
      return refusal
    },
    [runStructural, selectedNode, splitCommand],
  )

  /**
   * Put a new page in the deck and move to it — in front of the slide the author
   * pointed at, between two slides in the strip, or otherwise after the current
   * slide. Creating a page you cannot see would be a trap.
   *
   * The place is named by a slide rather than a number, and looked up when the
   * page is created: the dialog in between can take a while, and the deck the
   * page goes into is the one that is there then.
   */
  const insertPage = useCallback(
    (
      label: string,
      place: Pick<NewPageRequest, 'before' | 'after'>,
      command: (presentation: Presentation, index: number) => Result<Presentation>,
    ): boolean => {
      const current = useEditorStore.getState().presentation
      if (!current) return false
      const insertAt = insertionIndex(current.slides, place, currentSlideId)
      if (!run(label, (presentationState) => command(presentationState, insertAt))) return false
      const next = useEditorStore.getState().presentation?.slides[insertAt]
      if (next) {
        setDerivedView(null)
        useEditorStore.getState().selectSlide(next.id)
      }
      return true
    },
    [currentSlideId, run],
  )

  const insertSlide = useCallback(
    (hasTitle: boolean, root?: LayoutTemplate['root'], place: Pick<NewPageRequest, 'before' | 'after'> = {}) =>
      insertPage('add-slide', place, (presentationState, index) =>
        addSlide(presentationState, { index, hasTitle, root }),
      ),
    [insertPage],
  )

  const setNewPage = useCallback((request: NewPageRequest) => {
    if (request.kind === 'content') {
      insertSlide(true, undefined, request)
    } else {
      setNewPageDialog(request)
    }
  }, [insertSlide])

  const removeSlide = useCallback(
    (slideId: string) => run('delete-slide', (current) => deleteSlide(current, slideId)),
    [run],
  )


  const removeZone = useCallback(
    (action: 'clear' | 'delete', slideId: string, nodeId: string, contentDisposition: ContentDisposition) => {
      const command = action === 'clear' ? clearLayoutNode : deleteLayoutNode
      runStructural(`${action}-zone`, (current) => command(current, { slideId, nodeId, contentDisposition }))
    },
    [runStructural],
  )

  /**
   * Take the zone away.
   *
   * A title may cite, and a citation that goes away renumbers the deck, so a
   * label in a zone on a slide nobody touched can get wider. Som alt en person
   * gjør, avvises det ikke for det (`HUMAN_EDIT`): den sonen tegnes mindre.
   */
  const removeTitle = useCallback(() => {
    if (!contentSlide?.title) return
    const removed = contentSlide.title
    // Brukeren har bekreftet fjerningen eller valgt færre popuper.
    const done = run('toggle-title', (current) =>
      setSlideHasTitle(current, contentSlide.id, false, { ...HUMAN_EDIT, force: true }),
    )
    if (done) removedTitles.current.set(contentSlide.id, removed)
  }, [contentSlide, run])

  /**
   * Put the zone and the remembered text back in one command.
   *
   * One command for both, so a failure halfway cannot leave an empty title
   * zone behind. The remembered title is kept until it has actually been
   * restored. Tekst som ikke lenger får plass – tittelen selv, eller sonene
   * tittelen tar plass fra – tegnes mindre.
   */
  const restoreTitle = useCallback(() => {
    if (!contentSlide) return
    const remembered = removedTitles.current.get(contentSlide.id)
    const restored = run('toggle-title', (current) =>
      setSlideHasTitle(current, contentSlide.id, true, { ...HUMAN_EDIT, title: remembered }),
    )
    if (restored) removedTitles.current.delete(contentSlide.id)
  }, [contentSlide, run])

  /**
   * A new section.
   *
   * The heading is asked for up front rather than left blank: a section is a
   * heading, and an empty one is a coloured page that says nothing. En
   * overskrift for lang for linjen tas imot og settes i mindre skrift.
   */
  const insertSection = useCallback(
    (title: string, place: Pick<NewPageRequest, 'before' | 'after'> = {}) =>
      insertPage('add-section', place, (presentationState, index) =>
        addSection(presentationState, { index, title, ...HUMAN_EDIT }),
      ),
    [insertPage],
  )

  /**
   * A new interactive slide.
   *
   * The file has already passed the door in the dialog; the command checks it
   * again — the same rules, it is cheap — and the deck-wide budget, and a
   * refusal leaves the dialog open with the reason on screen. A slide is
   * created only when the command says yes, so a cancelled or refused dialog
   * never leaves an empty one behind.
   */
  const insertInteractive = useCallback(
    (source: InteractiveSource, name: string, place: Pick<NewPageRequest, 'before' | 'after'> = {}) =>
      insertPage('add-interactive', place, (presentationState, index) =>
        addInteractiveSlide(presentationState, {
          index,
          name,
          fileName: source.fileName,
          html: source.html,
        }),
      ),
    [insertPage],
  )

  const createSlideFromTemplate = useCallback(
    (template: LayoutTemplate) => {
      insertSlide(template.hasTitle, cloneSubtreeWithNewIds(template.root))
    },
    [insertSlide],
  )

  /**
   * One page along the deck, however the reader asked for it.
   *
   * The arrow keys, the wheel and a finger swiped across the slide all walk the
   * audience order, including generated reference and QR pages. `currentSlideId`
   * intentionally remains on the authored slide while a generated page is on
   * screen, so `derivedView` keeps that authored anchor while the visible page
   * id determines where the next step goes.
   *
   * Mens nøkkelbildene redigeres, går veien gjennom dem først: sliden forlates
   * fra det siste, eller bakover fra det første.
   */
  const stepDeck = useCallback(
    (delta: number) => {
      const visibleId = viewedDerivedPage?.id ?? currentSlideId
      if (!visibleId) return
      const index = pages.findIndex((page) => page.id === visibleId)
      if (index < 0) return
      const { keyframeId, selectKeyframe } = useKeyframeWorkspace.getState()
      const keyframe = showKeyframesStage && slide ? neighbouringKeyframe(slide, keyframeId, delta) : null
      if (keyframe) {
        selectKeyframe(keyframe)
        return
      }
      const next = pages[index + delta]
      if (!next) return

      if (isDerivedPage(next)) {
        if (!currentSlideId) return
        setDerivedView({ id: next.id, from: currentSlideId })
        return
      }

      setDerivedView(null)
      const arrival = unfoldedSurface === 'keyframes' && next.kind === 'authored-slide' ? arrivalKeyframe(next.slide, delta) : null
      if (arrival) selectKeyframe(arrival, next.id)
      useEditorStore.getState().selectSlide(next.id)
    },
    [currentSlideId, pages, showKeyframesStage, slide, unfoldedSurface, viewedDerivedPage],
  )

  /** When the wheel gesture in progress last sent an event. See below. */
  const lastWheelAt = useRef(0)

  /*
   * The mouse wheel steps through the deck, the same slide the up and down
   * arrow keys land on — but only while it hovers the stage itself. The
   * filmstrip and inspector panels can scroll their own content, and every
   * stage variant (editor, section, read-only derived page) shares the same
   * `stage-viewport` root, so that's the one selector this checks against
   * rather than naming the panels to exclude.
   *
   * The gesture clock is a ref and not a variable in the effect: `stepDeck`
   * changes with the slide it just moved to, so the effect re-subscribes on
   * every step — and a clock kept in its closure would be reset by the one
   * step it exists to be the only one of. That is what let a single swipe
   * walk the whole deck.
   */
  useEffect(() => {
    const onWheel = (event: WheelEvent): void => {
      if (presenting) return
      // Over a running miniapp the wheel is the app's, whatever it is over.
      if (isInteractiveRuntimeActive()) return
      const target = event.target instanceof Element ? event.target : null
      if (!target?.closest('[data-testid="stage-viewport"]')) return
      event.preventDefault()
      if (Math.abs(event.deltaY) < WHEEL_STEP_DEADZONE) return
      const now = Date.now()
      const quiet = now - lastWheelAt.current
      lastWheelAt.current = now
      if (quiet < WHEEL_GESTURE_GAP_MS) return
      stepDeck(event.deltaY > 0 ? 1 : -1)
    }
    window.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => window.removeEventListener('wheel', onWheel, { capture: true })
  }, [presenting, stepDeck])

  /* -------------------------------------------------------------- *
   * Drag and drop
   * -------------------------------------------------------------- */

  /*
   * The constraint here is the default for a surface that asks for nothing.
   * A slide in the strip is both a link and a drag handle and asks for
   * `surface` instead — see `dragActivation.ts`.
   */
  const sensors = useSensors(useSurfacePointerSensor())

  const handleDragStart = (event: DragStartEvent): void => {
    const data = event.active.data.current
    if (data?.kind !== 'sandbox-item') return
    setDragItemId(String(data.itemId))

    // Where a drop may land is the same question a press asks, so it has the
    // same answer — `placementTargets`. Decided here, in an event handler,
    // where the offscreen fit measurement is allowed to render synchronously.
    const current = useEditorStore.getState().presentation
    const activeSlide = useEditorStore.getState().currentContentSlide()
    if (!current || !activeSlide) {
      setDropTargets(new Set())
      return
    }
    setDropTargets(
      placementTargets(current, activeSlide.id, {
        kind: 'sandbox',
        itemId: String(data.itemId),
      }),
    )
  }

  const handleDragEnd = (event: DragEndEvent): void => {
    setDragItemId(null)
    setDropTargets(new Set())
    const { active, over } = event
    const data = active.data.current
    if (!over) return

    if (data?.kind === 'slide') {
      const targetIndex = presentation?.slides.findIndex((entry) => entry.id === over.id) ?? -1
      if (targetIndex < 0 || active.id === over.id) return
      // Reordering renumbers citations, so this is fit-validated like any
      // other change that can shrink what a zone has room for.
      run('reorder-slide', (current) =>
        moveSlide(current, String(active.id), targetIndex, HUMAN_EDIT),
      )
      return
    }

    if (data?.kind === 'sandbox-item') {
      const overId = String(over.id)
      if (!overId.startsWith('zone:') || !contentSlide) return
      runStructural('place-sandbox-item', (current) =>
        placeSandboxItem(current, {
          itemId: String(data.itemId),
          slideId: contentSlide.id,
          nodeId: overId.slice('zone:'.length),
          ...HUMAN_EDIT,
        }),
      )
    }
  }

  /* -------------------------------------------------------------- *
   * Placing content without dragging it
   * -------------------------------------------------------------- */

  /**
   * Start looking for a target zone.
   *
   * The legal targets are worked out here, in an event handler, for the reason
   * `handleDragStart` works them out there: deciding needs an offscreen render
   * per candidate, and React only allows a synchronous one outside a render
   * pass. Nothing is committed yet — this is the question, not the answer.
   */
  const beginPlacement = useCallback((next: PlacementSource) => {
    const current = useEditorStore.getState().presentation
    const slideId = useEditorStore.getState().currentContentSlide()?.id
    if (!current || !slideId) return
    const started: Placement = { ...next, slideId }
    const targets = placementTargets(current, slideId, started)
    if (targets.size === 0) {
      notify.warning('Ingen ledige soner på denne sliden kan ta imot innholdet.')
      return
    }
    setPlacement(started)
    setDropTargets(targets)
  }, [])

  const cancelPlacement = useCallback(() => {
    setPlacement(null)
    setDropTargets(new Set())
  }, [])

  const beginZoneImage = useCallback((nodeId: string, file: File) => {
    const request = zoneImageRequest(file, nodeId)
    if (!request) return
    cancelPlacement()
    void uploadZoneImage(request, 'delete')
  }, [cancelPlacement])

  /** The target was pressed. Same commands a drop would have run. */
  const commitPlacement = useCallback(
    (nodeId: string) => {
      const slide = useEditorStore.getState().currentContentSlide()
      if (!placement || !slide || placement.slideId !== slide.id) return
      if (placement.kind === 'image') {
        useEditorStore.getState().selectNode(nodeId)
        beginZoneImage(nodeId, placement.file)
        return
      }
      if (placement.kind === 'sandbox') {
        runStructural('place-sandbox-item', (current) =>
          placeSandboxItem(current, {
            itemId: placement.itemId,
            slideId: slide.id,
            nodeId,
            ...HUMAN_EDIT,
          }),
        )
      } else {
        runStructural('move-zone-content', (current) =>
          moveZoneContent(current, {
            slideId: slide.id,
            fromNodeId: placement.nodeId,
            toNodeId: nodeId,
            ...HUMAN_EDIT,
          }),
        )
      }
      useEditorStore.getState().selectNode(nodeId)
      cancelPlacement()
    },
    [beginZoneImage, cancelPlacement, placement, runStructural],
  )

  /*
   * A placement belongs to the slide its targets were measured on. Paging away
   * therefore does not cancel it — it simply is no longer the current one, and
   * the prompt and the highlighted zones go with the page, without an effect
   * having to notice and reset anything.
   */
  const activePlacement = placement?.slideId === currentSlideId ? placement : null
  const placingImage = activePlacement?.kind === 'image'

  useEffect(() => {
    let pasteFallback: number | undefined
    const clearPasteFallback = (): void => window.clearTimeout(pasteFallback)
    const canPasteOnStage = (): boolean =>
      !presenting && zonesOnStage && !isInteractiveRuntimeActive() && !hasOpenDialog()

    const onPasteKey = (event: KeyboardEvent): void => {
      if (
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'v' ||
        event.repeat || !hasStructuralClipboard() || !canPasteOnStage()
      ) return
      const target = event.target as HTMLElement | null
      if (target?.isContentEditable || target?.closest?.('input, textarea, select')) return
      const state = useEditorStore.getState()
      const slide = state.currentContentSlide()
      if (state.mode !== 'zone' || !slide || !state.selectedNodeId) return
      const leaf = findLeaf(slide.root, state.selectedNodeId)
      if (!leaf || leaf.content) return

      // Når systemets utklippstavle er tom, kan den interne kopien fortsatt
      // finnes uten at nettleseren sender noen innlimingshendelse.
      clearPasteFallback()
      pasteFallback = window.setTimeout(() => {
        const live = useEditorStore.getState()
        if (live.presentation?.id === state.presentation?.id && live.currentSlideId === slide.id &&
            live.selectedNodeId === leaf.id && live.mode === 'zone' && canPasteOnStage()) {
          void pasteClipboardIntoZone(leaf.id)
        }
      }, 150)
    }

    const onPaste = (event: ClipboardEvent): void => {
      clearPasteFallback()
      if (!canPasteOnStage()) return
      const target = event.target as HTMLElement | null
      if (target?.isContentEditable || target?.closest?.('input, textarea, select')) return
      const state = useEditorStore.getState()
      const slide = state.currentContentSlide()
      if (!slide) return

      const file = event.clipboardData && imageTransferFiles(event.clipboardData)[0]
      if (file) {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (slide.root.kind === 'leaf') {
          beginZoneImage(slide.root.id, file)
        } else {
          setStageFocus(null)
          setCompactPanel(null)
          beginPlacement({ kind: 'image', file })
        }
        return
      }

      // En vanlig tekstinnliming går til feltet. Slaids-innhold limes som før
      // inn i en valgt, tom sone når Soner-modus har tastaturet.
      if (state.mode !== 'zone' || !state.selectedNodeId) return
      const leaf = findLeaf(slide.root, state.selectedNodeId)
      if (leaf && !leaf.content) {
        event.preventDefault()
        void pasteClipboardIntoZone(leaf.id)
      }
    }
    window.addEventListener('keydown', onPasteKey, true)
    window.addEventListener('paste', onPaste, true)
    return () => {
      clearPasteFallback()
      window.removeEventListener('keydown', onPasteKey, true)
      window.removeEventListener('paste', onPaste, true)
    }
  }, [beginPlacement, beginZoneImage, presenting, zonesOnStage])

  /* -------------------------------------------------------------- *
   * Focused fields
   * -------------------------------------------------------------- */

  /**
   * Fill the compact stage with one field of the page, and write in it.
   *
   * A compact workspace's whole answer to "I want to change this". A long
   * press on the slide lands here, and so does a press in the text list: the
   * field is selected, the view fills the stage with it, and — because it is
   * then drawn several times larger — it simply *is* a writing surface, with
   * no second step to take and nothing extra to press. The same Tiptap
   * document, the same commands, the same undo history and the same fit
   * measurement as on a desktop; the only thing that differs is how big it is
   * drawn. A field with no text to type, a picture without a caption, is
   * focused just the same and has nothing to put a caret in.
   */
  const focusField = useCallback((fieldId: string, caret: ActiveField | null = null) => {
    const store = useEditorStore.getState()
    const slideId = store.currentSlideId
    if (!slideId) return
    // Typing happens in content mode; zone outlines and ratio handles are the
    // other mode's chrome, and a finger cannot mean both at once.
    store.setMode('content')
    // A title and a section's lines are text on the page without being zones,
    // so there is nothing for the selection to point at.
    if (isZoneField(fieldId)) store.selectNode(fieldId)
    setStageFocus({ slideId, fieldId, caret })
    // The stage has to be visible to be written on.
    setCompactPanel(null)
  }, [])

  /**
   * The same thing, from a finger that rested on the page.
   *
   * The caret is placed rather than left to the press that ends the gesture.
   * That press *sometimes* lands in the text — the field is re-laid out several
   * times larger the moment it is focused, so where the finger ends up is an
   * accident of the zoom — and a way in that works from one spot of a zone and
   * not from another is not a way in. It is still the first field of what was
   * pressed, never a guess at which of several; a tap inside the text moves the
   * caret from there, as it does anywhere else.
   */
  const focusPressedField = useCallback(
    (fieldId: string) => {
      const current = useEditorStore.getState().currentSlide()
      focusField(fieldId, current ? firstFieldIn(current, fieldId) : null)
    },
    [focusField],
  )

  /* -------------------------------------------------------------- *
   * Zone actions
   *
   * What can be done to a zone, said once and addressed by the zone it is
   * done to. The toolbar over the selection, the inspector and the context
   * menu all call these: the toolbar and the inspector with the selected zone,
   * the menu with whichever zone was right-clicked.
   * -------------------------------------------------------------- */

  const zoneHandlers: ZoneMenuHandlers | null = useMemo(() => {
    if (!contentSlide) return null
    const slideId = contentSlide.id
    return {
      addContent: (nodeId, kind) => addContentTo(nodeId, kind, { keepMode: true }),
      setContentKind: applyContentKindTo,
      copy: (nodeId) => void copyZoneToClipboard(nodeId),
      cut: (nodeId) => void cutZoneToClipboard(nodeId),
      paste: (nodeId) => void pasteClipboardIntoZone(nodeId),
      placeSandboxItem: (nodeId, itemId) =>
        void runStructural('place-sandbox-item', (current) =>
          placeSandboxItem(current, { itemId, slideId, nodeId, ...HUMAN_EDIT }),
        ),
      openSandbox: () => setSandboxOpen(true),
      moveContent: (nodeId) => beginPlacement({ kind: 'zone', nodeId }),
      moveToSandbox: (nodeId) => {
        runStructural('to-sandbox', (current) =>
          moveZoneContentToSandbox(current, { slideId, nodeId }),
        )
        setSandboxOpen(true)
      },
      split: (nodeId, axis) =>
        void runStructural('split-leaf', (current) =>
          splitLeaf(current, {
            slideId,
            nodeId,
            axis,
            weights: [1, 1],
            contentTargetIndex: 0,
            ...HUMAN_EDIT,
          }),
        ),
      openSplitDialog: (nodeId) => {
        useEditorStore.getState().selectNode(nodeId)
        setSplitOpen(true)
      },
      // A ratio a person picks is a resize by hand: see `weightsRefusal` in
      // `contextMenu/zoneMenu.ts`, which asks this same command.
      setWeights: (splitId, weights) =>
        void runStructural('ratio', (current) =>
          setSplitWeightsByHand(current, { slideId, nodeId: splitId, weights }),
        ),
      duplicate: (nodeId) => {
        const parentId = findParent(contentSlide.root, nodeId)?.id
        const done = runStructural('duplicate-zone', (current) =>
          duplicateLayoutNode(current, { slideId, nodeId, ...HUMAN_EDIT }),
        )
        // The copy is what the author is about to work on, so it is what is
        // selected: the sibling right after the original.
        const root = useEditorStore.getState().currentContentSlide()?.root
        const parent = done && root && parentId ? findSplit(root, parentId) : null
        const index = parent ? parent.children.findIndex((child) => child.id === nodeId) : -1
        if (parent && index >= 0) useEditorStore.getState().selectNode(parent.children[index + 1].id)
      },
      // The zone keeps its id, so the selection follows it to its new place.
      reorder: (nodeId, toIndex) =>
        void runStructural('reorder-zone', (current) =>
          reorderLayoutNode(current, { slideId, nodeId, toIndex, ...HUMAN_EDIT }),
        ),
      clear: (nodeId) => removeZone('clear', slideId, nodeId, 'delete'),
      remove: (nodeId) => removeZone('delete', slideId, nodeId, 'delete'),
    }
  }, [addContentTo, applyContentKindTo, beginPlacement, contentSlide, removeZone, runStructural])

  /**
   * Del sonen det skrives i, og la markøren følge teksten.
   *
   * Sonen som deles, blir en deling med nye barn, så feltet med markøren finnes
   * ikke lenger etterpå. Teksten står uendret i barnet som fikk innholdet, og
   * markøren settes der, på samme sted i teksten.
   */
  const splitTypedZone = useCallback(
    (field: ActiveField, at: number, axis: Axis) => {
      const slideId = useEditorStore.getState().currentSlideId
      if (!zoneHandlers || !slideId) return
      zoneHandlers.split(field.nodeId, axis)
      const root = useEditorStore.getState().currentContentSlide()?.root
      const split = root ? findSplit(root, field.nodeId) : null
      const holder = split?.children.find((child) => child.kind === 'leaf' && child.content)
      if (!holder) return
      const caret = { ...field, nodeId: holder.id, at }
      // En fokusert skriveflate (kompakt, eller en forminsket sone på desktop)
      // følger teksten til barnet, ellers blir ingen av de nye feltene skrivbare.
      setStageFocus((current) =>
        current?.fieldId === field.nodeId ? { ...current, fieldId: holder.id, caret } : current,
      )
      setCaretRequest({ slideId, field: caret })
    },
    [zoneHandlers],
  )

  /**
   * Open the zone menu for one zone.
   *
   * The zone is selected first, so the outline and the inspector say which
   * zone the menu is about — selecting is not a change of mode, and the mode
   * is left exactly as it was. Whether each entry can be used is measured
   * here, in an event handler, where the offscreen fit measurement may render.
   */
  const openZoneMenu = useCallback(
    (nodeId: string, anchor: MenuAnchor, keyboard = false): boolean => {
      const state = useEditorStore.getState()
      const slide = state.currentContentSlide()
      if (!state.presentation || !slide || !zoneHandlers) return false
      const menu = zoneModeMenu(
        { presentation: state.presentation, slide, nodeId, checks: HUMAN_EDIT },
        zoneHandlers,
      )
      if (!menu) return false
      state.selectNode(nodeId)
      openContextMenu({ anchor, title: menu.title, entries: menu.entries, keyboard })
      return true
    },
    [openContextMenu, zoneHandlers],
  )

  /** What a menu about text opens: the dialogs the formatting toolbar opens. */
  const textHandlers: TextMenuHandlers = useMemo(
    () => ({
      optimizeAsset: (assetId) => setOptimizeScope({ kind: 'asset', assetId }),
      insertReference: () => setReferencesOpen(true),
      copyText: (text) => {
        void navigator.clipboard.writeText(text).then(
          () => notify.info('Teksten ble kopiert.'),
          () => notify.error('Teksten kunne ikke kopieres.'),
        )
      },
    }),
    [],
  )

  /** What the content menu's entries open: the dialogs the toolbar and inspector open. */
  const contentHandlers: ContentMenuHandlers | null = useMemo(() => {
    if (!contentSlide || !zoneHandlers) return null
    return {
      ...textHandlers,
      addContent: zoneHandlers.addContent,
      setContentKind: zoneHandlers.setContentKind,
      paste: zoneHandlers.paste,
      placeSandboxItem: zoneHandlers.placeSandboxItem,
      openSandbox: zoneHandlers.openSandbox,
      pickImage: (nodeId) => {
        useEditorStore.getState().selectNode(nodeId)
        setImageOpen('zone')
      },
      optimizePanel: (nodeId) => setOptimizeScope({ kind: 'panel', slideId: contentSlide.id, nodeId }),
      editVideo: (nodeId) => setVideoTarget({ kind: 'zone', slideId: contentSlide.id, nodeId }),
    }
  }, [contentSlide, textHandlers, zoneHandlers])

  /**
   * Open the content menu for something in one zone.
   *
   * The zone is selected, as a click in it would, so the inspector shows what
   * the menu is about; the slide title belongs to no zone and selects none.
   */
  const openContentMenu = useCallback(
    (nodeId: string, target: ContentTarget, anchor: MenuAnchor, keyboard = false): boolean => {
      const state = useEditorStore.getState()
      const slide = state.currentContentSlide()
      if (!state.presentation || !slide || !contentHandlers) return false
      const menu = contentModeMenu(
        {
          presentation: state.presentation,
          slide,
          nodeId,
          checks: HUMAN_EDIT,
          commit: (label, change) => useEditorStore.getState().run(label, change),
        },
        contentHandlers,
        target,
      )
      if (!menu) return false
      if (nodeId !== TITLE_NODE_ID) state.selectNode(nodeId)
      openContextMenu({ anchor, title: menu.title, entries: menu.entries, keyboard })
      return true
    },
    [contentHandlers, openContextMenu],
  )

  /**
   * A right-click on the stage, with what the geometry found under it.
   *
   * Zone mode is about the zones, so a zone gets its menu wherever it was
   * pressed. Content mode is about what is in them, so the menu is about
   * whatever the pointer is on. Anything this does not answer is left to the
   * browser.
   */
  const handleStageMenu = useCallback(
    (hit: StageMenuHit, anchor: MenuAnchor): boolean => {
      if (useEditorStore.getState().mode === 'zone') {
        if (hit.fieldId === TITLE_NODE_ID) return false
        return openZoneMenu(hit.fieldId, anchor)
      }
      return openContentMenu(hit.fieldId, contentTargetAt(hit.target, anchor, hit.fieldId), anchor)
    },
    [openContentMenu, openZoneMenu],
  )

  /** Open the menu for the section on screen, about one of its lines when `at` is one. */
  const openSectionMenu = useCallback(
    (at: FieldTarget | null, anchor: MenuAnchor, keyboard = false): boolean => {
      const { presentation, currentSlideId } = useEditorStore.getState()
      const section = presentation?.slides.find((each) => each.id === currentSlideId)
      if (!presentation || section?.kind !== 'section') return false
      const menu = sectionMenu(
        {
          section,
          isFront: presentation.slides[0]?.id === section.id,
          commit: (label, change) => useEditorStore.getState().run(label, change),
        },
        textHandlers,
        at,
      )
      openContextMenu({ anchor, title: menu.title, entries: menu.entries, keyboard })
      return true
    },
    [openContextMenu, textHandlers],
  )

  /** A right-click on a section page: on one of its lines, or beside them. */
  const handleSectionMenu = useCallback(
    (fieldId: string | null, target: Element | null, anchor: MenuAnchor): boolean => {
      const found: ContentTarget = fieldId ? contentTargetAt(target, anchor, fieldId) : { kind: 'zone' }
      return openSectionMenu('at' in found ? found.at : null, anchor)
    },
    [openSectionMenu],
  )

  /*
   * The selected zone's actions, for the inspector and the icon row over the
   * zone. Named and drawn as the zone menu names them (`ZONE_ACTIONS`), and
   * only those that apply to this zone are offered: an empty zone has no
   * content to move, and a split has no content kind. What is offered but
   * cannot be done says why.
   */
  const zoneActions: ZoneAction[] = useMemo(() => {
    if (!contentSlide || !selectedNodeId || !selectedNode || !zoneHandlers) return []
    const isLeaf = selectedNode.kind === 'leaf'
    const quickSplit = isLeaf && quickSplitAxis
    const content = selectedLeaf?.content ?? null
    const isRoot = contentSlide.root.id === selectedNodeId
    const panel = content ? imagePanelOf(content) : null
    const actions: ZoneAction[] = []

    if (isLeaf) {
      actions.push(
        {
          id: 'content',
          group: 'content',
          label: content ? 'Endre innholdstype' : 'Legg til innhold',
          icon: content ? CONTENT_KIND_ICONS[content.kind] : 'plus',
          tone: content ? CONTENT_KIND_TONES[content.kind] : undefined,
          onSelect: () => undefined,
          menu: selectionKindOptions.map((option) => ({
            id: option.kind,
            label: option.label,
            icon: option.icon,
            tone: option.tone,
            checked: option.kind === content?.kind,
            disabled: option.disabled,
            reason: option.reason,
            onSelect: () => applyContentKind(option.kind),
          })),
        },
        {
          id: 'image',
          group: 'content',
          // Said as the content menu says it: a picture panel's file is put in
          // or replaced where it is; any other zone is asked where it goes.
          label: panel ? (panel.assetId ? 'Erstatt bildet …' : 'Sett inn bilde …') : 'Sett inn bilde fra fil …',
          icon: 'image-add',
          tone: 'media',
          onSelect: () => setImageOpen(panel ? 'zone' : 'ask'),
        },
      )
    }
    if (content) {
      actions.push(
        {
          id: 'move',
          group: 'content',
          ...ZONE_ACTIONS.moveContent,
          onSelect: () => zoneHandlers.moveContent(selectedNodeId),
          testId: 'zone-action-move',
        },
        {
          id: 'sandbox',
          group: 'content',
          ...ZONE_ACTIONS.toSandbox,
          onSelect: () => zoneHandlers.moveToSandbox(selectedNodeId),
        },
      )
    }
    actions.push(
      {
        id: 'split',
        group: 'zone',
        ...(isLeaf ? { ...ZONE_ACTIONS.split, label: quickSplit ? ZONE_ACTIONS.split.label : `${ZONE_ACTIONS.split.label} …` } : ZONE_ACTIONS.editSplit),
        onSelect: () => {
          if (quickSplit) zoneHandlers.split(selectedNodeId, quickSplit)
          else zoneHandlers.openSplitDialog(selectedNodeId)
        },
        testId: 'zone-action-split',
      },
      /*
       * Everything else the zone menu has, from a button: the way to it for a
       * finger, which has no right button, and for anyone who did not know
       * there was a menu to right-click for.
       */
      {
        id: 'more',
        group: 'zone',
        label: 'Flere valg',
        icon: 'more',
        onSelect: (anchor) => void openZoneMenu(selectedNodeId, anchorBelow(anchor)),
      },
    )
    if (canClearZone(selectedNode)) {
      actions.push({
        id: 'clear',
        group: 'zone',
        danger: true,
        ...ZONE_ACTIONS.clear,
        onSelect: () => zoneHandlers.clear(selectedNodeId),
      })
    }
    actions.push({
      id: 'delete',
      group: 'zone',
      danger: true,
      ...ZONE_ACTIONS.remove,
      disabled: isRoot,
      reason: isRoot ? ROOT_REMOVE_REASON : null,
      onSelect: () => zoneHandlers.remove(selectedNodeId),
    })
    return actions
  }, [
    applyContentKind,
    contentSlide,
    openZoneMenu,
    quickSplitAxis,
    selectedLeaf,
    selectedNode,
    selectedNodeId,
    selectionKindOptions,
    zoneHandlers,
  ])

  /**
   * The menu the keyboard asks for. Whether one opened, so the key is only
   * taken from the browser when it did.
   */
  const openKeyboardMenu = useCallback((): boolean => {
    const state = useEditorStore.getState()
    const { editor } = useActiveEditor.getState()
    const field = state.activeField
    const typing = editor?.isFocused && field ? { editor, field } : null
    const caret = typing ? typing.editor.view.coordsAtPos(typing.editor.state.selection.from) : null
    const atCaret = caret ? { x: caret.left, y: caret.bottom } : null
    const page = state.presentation?.slides.find((each) => each.id === state.currentSlideId)
    if (page?.kind === 'section') {
      const stageSlide = document.querySelector('[data-testid="stage-slide"]')
      const anchor = atCaret ?? (stageSlide ? anchorInside(stageSlide) : null)
      return anchor ? openSectionMenu(typing, anchor, true) : false
    }
    if (state.mode === 'content' && typing && atCaret && state.currentContentSlide()) {
      return openContentMenu(typing.field.nodeId, contentTargetOfSelection(typing.editor, typing.field), atCaret, true)
    }
    const selected = state.selectedNodeId
    if (!selected) return false
    if (state.mode === 'zone') {
      const outline = document.querySelector(`[data-node-outline="${CSS.escape(selected)}"]`)
      return outline ? openZoneMenu(selected, anchorInside(outline), true) : false
    }
    const zone = document.querySelector(`.slide-zone[data-node-id="${CSS.escape(selected)}"]`)
    return zone ? openContentMenu(selected, { kind: 'zone' }, anchorInside(zone), true) : false
  }, [openContentMenu, openSectionMenu, openZoneMenu])

  /* -------------------------------------------------------------- *
   * Keyboard
   * -------------------------------------------------------------- */

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (presenting) return
      // A running miniapp owns the keyboard: no paging, no zone walking, no
      // undo, no F5 — and no `preventDefault`, so a key on Slaids' own exit
      // button is still a press on that button.
      if (isInteractiveRuntimeActive()) return
      // Avspilling på scenen eier piltastene, mellomrom og Escape, som i
      // presentasjonsmodus (`KeyframesStage`, `StepsStage`).
      if ((stepsPlaying || keyframesPlaying) && !(event.ctrlKey || event.metaKey)) return
      const target = event.target as HTMLElement | null
      // The open context menu has the keyboard: its arrows walk its entries,
      // not the deck or the zones behind it.
      if (target?.closest?.('[role="menu"]')) return
      const typing =
        target?.isContentEditable ||
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT'

      const meta = event.ctrlKey || event.metaKey

      /*
       * Undo and redo are the document's, always, and the editors inside it
       * keep no history of their own (see `extensions.ts`). Capture phase and
       * `stopImmediatePropagation` are what make that true no matter what has
       * focus: a rich-text field, a dialog, a floating window — the deck is one
       * document, so one Ctrl+Z steps back through one history.
       */
      if (meta && (event.key.toLowerCase() === 'z' || event.key.toLowerCase() === 'y')) {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (event.key.toLowerCase() === 'y' || event.shiftKey) redo()
        else undo()
        return
      }
      if (meta && event.key.toLowerCase() === 'e') {
        event.preventDefault()
        toggleMode()
        return
      }
      if (event.key === 'F5') {
        event.preventDefault()
        setPresenting(true)
        return
      }

      const state = useEditorStore.getState()
      /** Tastene gjelder sonene. Et nøkkelbilde på scenen har ingen soner å gå mellom. */
      const zoneMode = state.mode === 'zone' && !showKeyframesStage

      const shortcut = editorShortcutFor(event)
      if (shortcut && state.presentation && !hasOpenDialog()) {
        let act: (() => void) | undefined
        if (shortcut === 'sandbox') act = toggleSandbox
        if (shortcut === 'slide') act = () => setNewPage({ kind: 'content' })
        const editor = useActiveEditor.getState().editor
        if (shortcut === 'reference') {
          if (editor?.isFocused && editor.isEditable && typeof editor.commands.insertCitation === 'function') {
            act = textHandlers.insertReference
          }
        }

        /*
         * Sonen hurtigtastene gjelder: den valgte sonen – den samme som
         * inspektøren viser, også i innholdsredigering – eller, mens det skrives,
         * sonen feltet med markøren ligger i. Skrives det i noe som ikke er en
         * sone, som slidetittelen eller et felt i inspektøren, gjelder de ingen.
         */
        const field = editor?.isFocused ? state.activeField : null
        const typedInZone = state.mode === 'content' && field && isZoneTextField(field) ? field : null
        const slide = state.currentContentSlide()
        const id = typing ? typedInZone?.nodeId : state.selectedNodeId
        if (slide && zonesOnStage && id && zoneHandlers) {
          const node = findNode(slide.root, id)
          const axis = splitAxisFor(shortcut)
          if (axis && node?.kind === 'leaf') {
            act = typedInZone && editor
              ? () => splitTypedZone(typedInZone, editor.state.selection.head, axis)
              : () => zoneHandlers.split(id, axis)
          }
        }
        // Tømming, sletting og flytting til sandkassen hører til soneredigeringen.
        if (!typing && state.mode === 'zone' && slide && zonesOnStage && id && zoneHandlers) {
          const node = findNode(slide.root, id)
          if (shortcut === 'clear' && node && canClearZone(node)) act = () => zoneHandlers.clear(id)
          if (shortcut === 'remove' && node && id !== slide.root.id) act = () => zoneHandlers.remove(id)
          if (shortcut === 'toSandbox' && node?.kind === 'leaf' && node.content) {
            act = () => zoneHandlers.moveToSandbox(id)
          }
        }

        if (act) {
          event.preventDefault()
          if (!event.repeat) act()
          return
        }
      }

      /*
       * Escape leaves zone editing for content editing.
       *
       * Only when nothing is stacked on top: a dialog owns Escape while it is
       * open, and closing it *and* dropping out of zone mode from one press
       * would undo a mode the user did not ask to leave.
       */
      if (event.key === 'Escape' && zoneMode && !hasOpenDialog()) {
        event.preventDefault()
        setMode('content')
        return
      }

      /*
       * Shift+F10 and the menu key open the menu for what the keyboard is on,
       * the way a right-click there would: in a field being typed in, for the
       * selection; otherwise for the selected zone. Opened on the thing
       * itself, so the menu visibly belongs to it.
       */
      if ((event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) && !hasOpenDialog()) {
        // A page in the slide overview opens its own menu; see `Filmstrip`.
        if (target?.closest?.('[data-page-menu]')) return
        if (!showKeyframesStage && openKeyboardMenu()) event.preventDefault()
        return
      }

      if (typing) return
      /*
       * A dialog's own keys are its own: arrows move between its choices (the
       * split dialog's direction, say), not through the deck or the zone tree
       * behind it — where a step would also change the zone the dialog is
       * about.
       */
      if (target?.closest?.('[role="dialog"]')) return
      // Det samme gjelder temaflaten: fanene, høydehåndtaket og valgene der
      // har sine egne piltaster, og et trykk der skal ikke bla i dekket.
      // Unntaket er pilene opp og ned mens nøkkelbildene redigeres: en vanlig
      // knapp i flaten bruker dem ikke, og da går de gjennom nøkkelbildene.
      const throughKeyframes = showKeyframesStage && target?.matches?.('button:not([role])') && /^Arrow(Up|Down)$/.test(event.key)
      if (target?.closest?.('[data-theme-workspace]') && !throughKeyframes) return

      /*
       * Up and down move through the deck — but not over the shoulder of
       * someone editing text, where they move the caret between lines, and not
       * in zone mode, where they walk the layout tree.
       */
      if (!zoneMode && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault()
        stepDeck(event.key === 'ArrowDown' ? 1 : -1)
        return
      }

      if (!zoneMode) return

      /*
       * Shift with an arrow moves the selected zone one place among its
       * siblings instead of walking to the next one — the same step the zone
       * menu's «Flytt sone» takes.
       */
      const step = event.shiftKey && !meta && !event.altKey ? reorderStepForKey(event.key) : null
      if (step !== null) {
        event.preventDefault()
        const activeSlide = state.currentContentSlide()
        const nodeId = state.selectedNodeId
        const parent = activeSlide && nodeId ? findParent(activeSlide.root, nodeId) : null
        if (!parent || !nodeId || !zoneHandlers) return
        const toIndex = parent.children.findIndex((child) => child.id === nodeId) + step
        if (toIndex >= 0 && toIndex < parent.children.length) zoneHandlers.reorder(nodeId, toIndex)
        return
      }

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault()
        const direction =
          event.key === 'ArrowUp'
            ? 'up'
            : event.key === 'ArrowDown'
              ? 'down'
              : event.key === 'ArrowLeft'
                ? 'left'
                : 'right'
        state.navigate(direction)
        return
      }

      if (!meta) return
      // Klipp ut og kopier soneinnhold gjelder bare slides med soner.
      const activeSlide = state.currentContentSlide()
      if (!activeSlide || !state.selectedNodeId) return
      const leaf = findLeaf(activeSlide.root, state.selectedNodeId)
      const key = event.key.toLowerCase()

      if ((key === 'c' || key === 'x') && leaf?.content) {
        event.preventDefault()
        if (key === 'c') copyZoneToClipboard(leaf.id)
        else cutZoneToClipboard(leaf.id)
      }
    }

    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [
    keyframesPlaying, openKeyboardMenu, presenting, redo, setMode, setNewPage, showKeyframesStage, splitTypedZone,
    stepDeck, stepsPlaying, textHandlers, toggleMode, toggleSandbox, undo, zoneHandlers, zonesOnStage,
  ])

  /* -------------------------------------------------------------- *
   * Render
   * -------------------------------------------------------------- */

  if (loading) return <div className="editor-loading">Laster presentasjon …</div>
  if (loadError) {
    return (
      <div className="editor-loading">
        <p className="error-text">{loadError}</p>
        <button type="button" className="btn" onClick={onClose}>
          Tilbake til biblioteket
        </button>
      </div>
    )
  }
  if (!presentation || !slide) return <div className="editor-loading">Laster …</div>

  /** Where the page a new-page dialog creates will go, as the strip says it. */
  const newPagePlacement = newPage
    ? placementText(presentation.slides, insertionIndex(presentation.slides, newPage, currentSlideId))
    : undefined
  /**
   * Videodialogen: en ny videoslide der `newPage` sier, eller videoen i en sone
   * eller på en videoslide. Lagret er én kommando; avbrutt er ingen.
   */
  const closeVideoDialog = (open: boolean): void => {
    if (open) return
    setVideoTarget(null)
    if (newPage?.kind === 'video') setNewPageDialog(null)
  }
  const editedVideo = videoTarget ? videoAt(presentation, videoTarget) : null
  const videoDialog: ComponentProps<typeof VideoDialog> =
    newPage?.kind === 'video'
      ? {
          open: true,
          title: 'Ny videoslide',
          description: withPlacement(newPagePlacement, `En videoslide viser én video fra ${providerList(VIDEO_PROVIDERS, 'eller')} over hele siden.`),
          initial: null,
          submitLabel: 'Sett inn',
          onOpenChange: closeVideoDialog,
          onSubmit: (video) =>
            insertPage('add-video', newPage, (current, index) => addVideoSlide(current, { index, video })),
        }
      : {
          open: videoTarget !== null,
          title: videoTarget?.kind === 'slide' ? 'Endre videoslide' : 'Video i sonen',
          initial: editedVideo,
          submitLabel: editedVideo ? 'Lagre' : 'Sett inn',
          onOpenChange: closeVideoDialog,
          onSubmit: (video) =>
            videoTarget !== null &&
            run('video-edit', (current) => setVideoAt(current, videoTarget, video, HUMAN_EDIT)),
        }
  if (presenting) {
    return (
      <PresentView
        presentation={presentation}
        startIndex={presentation.slides.findIndex((entry) => entry.id === currentSlideId)}
        shareUrl={shareUrl}
        onExit={(lastSlideId) => {
          useEditorStore.getState().selectSlide(lastSlideId)
          setPresenting(false)
        }}
      />
    )
  }

  const draggedItem = dragItemId
    ? presentation.sandbox.find((item) => item.id === dragItemId) ?? null
    : null

  /* -------------------------------------------------------------- *
   * The shell
   *
   * The three big surfaces are built once, here, and handed to whichever shell
   * is mounted. Exactly one of them is — see `shell/editorShell.ts` — so there
   * is one Tiptap tree, one set of drop targets and one thing being measured,
   * whatever size the window is.
   * -------------------------------------------------------------- */

  /*
   * Whether the focus is still about something on screen, as opposed to where
   * it was last put. An undo that deletes the zone, a title switched off, a
   * page turn and a generated page opened over the slide all land on the state
   * that is true now — see `liveFocus`.
   *
   * A derived page is a *view of* a slide rather than the slide, so there is no
   * field of it to focus: the rect is asked for against `null`, which is the
   * same answer a page with no such field gives.
   */
  const focusCandidateRect =
    stageFocus && zonesOnStage
      ? focusFieldRect(slide, presentation, stageFocus.fieldId)
      : null
  const focus = liveFocus(stageFocus, { slideId: currentSlideId, rect: focusCandidateRect, mode })
  const focusRect = focus ? focusCandidateRect : null
  /** Whether the focused field is one there is anything to type in. */
  const focusedText = focus && slide ? firstFieldIn(slide, focus.fieldId) !== null : false

  /*
   * The pinch belongs to this page and this field; anywhere else there is none.
   */
  const zoomKey = `${viewedDerivedPage?.id ?? currentSlideId ?? ''}:${focus?.fieldId ?? ''}`
  const zoom = stageZoom.key === zoomKey ? stageZoom.zoom : NO_ZOOM

  /*
   * Hidden is not the same as gone, and here it has to be gone.
   *
   * Reading the two through a derived value is what makes them fall to what is
   * true — but the stale value is still in state, and a page can come *back*:
   * focus a field, turn to another slide and back, and a focused view nobody
   * asked for would return, with the magnification taken inside it. So what is
   * no longer live is discarded on the spot.
   *
   * A set during render rather than in an effect, which is React's own answer
   * to "adjust state when something changes": it re-renders before anything is
   * painted, so the view that was let go is never on screen for a frame. Both
   * are conditional on there being something to drop, so neither can loop.
   */
  if (stageFocus !== null && focus !== stageFocus) setStageFocus(focus)
  // Samme mønster for markørønsket: det som ikke lenger gjelder, slippes straks.
  const liveCaretRequest =
    caretRequest &&
    caretRequest.slideId === currentSlideId &&
    mode === 'content' &&
    !sameField(activeField, caretRequest.field)
      ? caretRequest.field
      : null
  if (caretRequest !== null && liveCaretRequest === null) setCaretRequest(null)
  if (stageZoom.key !== zoomKey && isZoomed(stageZoom.zoom)) {
    setStageZoom({ key: zoomKey, zoom: NO_ZOOM })
  }
  const changeZoom = (update: (current: StageZoom) => StageZoom): void => {
    setStageZoom((previous) => ({
      key: zoomKey,
      // A pinch sends several moves per frame, and each has to build on the one
      // before it rather than on whatever the last render drew.
      zoom: update(previous.key === zoomKey ? previous.zoom : NO_ZOOM),
    }))
  }

  /**
   * Out of the focused field, all the way, in one press.
   *
   * Not a step down a ladder: the focused field is one mode and the whole page
   * is the other, so leaving means leaving both the writing surface and the
   * view that made it one — and the magnification taken on top of it, which
   * belonged to the field rather than to the page. One × does all of it, and
   * there is nothing left behind to press again.
   */
  const exitFocus = (): void => {
    if (focus) setStageFocus(null)
    changeZoom(() => NO_ZOOM)
  }

  /*
   * The pinch, handed to whichever page is on the stage.
   *
   * Every page kind gets it, not only the one with zones: the requirement is
   * that a pinch *inside the slide area* magnifies the slide rather than the
   * application, and a section or a generated page is as much the slide area
   * as a content slide is. They share one `StageSurface`, so it is the same
   * transform in all four cases and not four of them.
   */
  const stageZoomProps = compact ? { zoom, onZoomChange: changeZoom } : {}
  /*
   * What a compact stage needs to be a writing surface: which field is one,
   * where it is drawn, and the gesture that gets there. Built once, because a
   * slide and a section answer the same three questions about different
   * fields — and a second copy of the answer is a second interaction model.
   */
  const stageFocusProps = compact
    ? {
        textEditing: focus ? ({ only: focus.fieldId } as const) : ('none' as const),
        focusRect,
        caret: focus?.caret ?? null,
        onLongPressField: focusPressedField,
      }
    : focus
      ? /* A roomy workspace focuses a field only to write in text a person's
           resize drew small (`ShrunkZoneNotice`): the same view, entered from
           the inspector rather than by a long press. */
        { textEditing: { only: focus.fieldId } as const, focusRect, caret: focus.caret }
      : { caret: liveCaretRequest }

  const stageNode = viewedDerivedPage ? (
    <ReadOnlySlideStage
      page={viewedDerivedPage}
      note={derivedPageNote(viewedDerivedPage)}
      {...stageZoomProps}
    />
  ) : showKeyframesStage ? (
    <KeyframesStage key={`stage:${currentSlideId}`} paused={presenting} {...stageZoomProps} />
  ) : section ? (
    <LogoDragScope>
      <SectionStage
        section={shownSlide?.kind === 'section' ? shownSlide : section}
        {...stageFocusProps}
        {...stageZoomProps}
        onContextMenu={handleSectionMenu}
      />
    </LogoDragScope>
  ) : interactive ? (
    // Keyed by the slide, so moving between two interactive slides replaces
    // the surface — and closes whatever was running on it. The stage and the
    // inspector are siblings in one list, so the two keys must differ: React
    // keys siblings by key alone, and two children under one key leave one of
    // them never removed.
    <InteractiveStage key={`stage:${interactive.id}`} slide={interactive} {...stageZoomProps} />
  ) : videoPage ? (
    <VideoStage key={`stage:${videoPage.id}`} slide={videoPage} {...stageZoomProps} />
  ) : showStepsStage && contentSlide ? (
    <StepsStage slide={shownSlide?.kind === 'content' ? shownSlide : contentSlide} {...stageZoomProps} />
  ) : contentSlide ? (
    <LogoDragScope>
      <EditorStage
        slide={shownSlide?.kind === 'content' ? shownSlide : contentSlide}
        actions={zoneActions}
        onAddContent={addContentTo}
        onPickImage={(nodeId) => {
          useEditorStore.getState().selectNode(nodeId)
          setImageOpen('zone')
        }}
        onPickVideo={(nodeId) => {
          useEditorStore.getState().selectNode(nodeId)
          setVideoTarget({ kind: 'zone', slideId: contentSlide.id, nodeId })
        }}
        onDropImage={beginZoneImage}
        dropTargets={dropTargets}
        // While a field is focused, a press means "put the caret here" again —
        // which is what the field was made big enough for.
        selectOnTap={compact && !focus}
        chrome={!compact}
        {...stageFocusProps}
        {...stageZoomProps}
        onPlace={activePlacement ? commitPlacement : null}
        onContextMenu={handleStageMenu}
      />
    </LogoDragScope>
  ) : null

  const inspectorNode = viewedDerivedPage ? (
    <InspectorPanel>
      <InspectorHeader
        icon={viewedDerivedPage.kind === 'qr' ? 'qr' : 'reference'}
        title={viewedDerivedPage.kind === 'qr' ? 'Avledet QR-side' : 'Avledet slide'}
        detail="Lages automatisk og har ingen soner å redigere."
      />
      <p className="hint">
        {viewedDerivedPage.kind === 'qr'
          ? 'QR-koden peker på delingslenken og lages av Del-knappen. Siden ligger alltid helt sist, etter referansesidene, og forsvinner når du slår av delingen. Du kan også skjule den og slå den på igjen under Presentasjon → QR-kodeside til slutt ved deling.'
          : 'Denne sliden bygges fra referansene som faktisk er i bruk. Nummereringen følger rekkefølgen de først nevnes i, og oppdateres automatisk.'}
      </p>
      {viewedDerivedPage.kind === 'qr' && (
        <button
          type="button"
          className="btn btn--sm"
          onClick={toggleShareQrPage}
          data-testid="hide-share-qr-page"
        >
          <Icon name="qr" size={15} /> Ikke vis QR-siden
        </button>
      )}
    </InspectorPanel>
  ) : showKeyframesStage ? (
    <ElementsPanel key={`elements:${currentSlideId}`} />
  ) : section ? (
    <SectionInspector section={section} />
  ) : interactive ? (
    <InteractiveInspector key={`inspector:${interactive.id}`} slide={interactive} />
  ) : videoPage ? (
    <VideoInspector
      key={`inspector:${videoPage.id}`}
      slide={videoPage}
      onEdit={() => setVideoTarget({ kind: 'slide', slideId: videoPage.id })}
    />
  ) : contentSlide ? (
    <Inspector
      // Remounting per selection drops any half-finished panel state, so a
      // dialog can never apply to the wrong zone.
      key={selectedNodeId ?? 'none'}
      slide={contentSlide}
      actions={zoneActions}
      contentKinds={selectionKindOptions}
      onSetContentKind={applyContentKind}
      onOptimizeImage={(nodeId) =>
        setOptimizeScope({ kind: 'panel', slideId: contentSlide.id, nodeId })
      }
      onEditVideo={(nodeId) => setVideoTarget({ kind: 'zone', slideId: contentSlide.id, nodeId })}
      readableEditing={{
        enlarged: focus !== null,
        onEnlarge: focusPressedField,
        onShowSlide: exitFocus,
      }}
    />
  ) : null

  const shellProps: EditorShellProps = {
    // A derived page is generated and read-only, and it is what the stage is
    // showing — so it is what the panels answer about, not the authored slide
    // the view was opened from.
    slide: viewedDerivedPage ? null : slide,
    fontState,
    panels: {
      ideasOpen,
      sandboxOpen,
      setIdeasOpen,
      setSandboxOpen,
      compactPanel,
      setCompactPanel,
    },
    toolbar: {
      title: presentation.title,
      hasTitleZone: contentSlide?.title != null,
      canToggleTitle: viewedDerivedPage === null && contentSlide !== null,
      selectionIsLeaf:
        zonesOnStage && contentSlide !== null && selectedNode?.kind === 'leaf',
      selectionHasContent: Boolean(selectedLeaf?.content),
      selectedKind: zonesOnStage ? (selectedLeaf?.content?.kind ?? null) : null,
      canEditZones: zonesOnStage && contentSlide !== null,
      sandboxCount: presentation.sandbox.length + (presentation.sandboxSlides?.length ?? 0),
      onBack: handleBack,
      backPending: leaving,
      onRename: () => {
        setRenameValue(presentation.title)
        setRenameOpen(true)
      },
      onToggleTitle: () => {
        if (contentSlide?.title != null) {
          removeTitle()
          return
        }
        restoreTitle()
      },
      onSetContentKind: applyContentKind,
      contentKinds: selectionKindOptions,
      onOpenReferences: () => setReferencesOpen(true),
      onOpenTemplates: () => setTemplatesOpen(true),
      onOpenImage: () => setImageOpen('ask'),
      onToggleIdeas: () => setIdeasOpen((open) => !open),
      onToggleSandbox: toggleSandbox,
      ideasOpen,
      sandboxOpen,
      onShowShortcuts: () => setShortcutsOpen(true),
      onEditAutocorrect: () => setAutocorrectOpen(true),
      onPresent: () => setPresenting(true),
      onOpenImageBrief: () => setImageStep('brief'),
      onOptimizeImages: () => setOptimizeScope({ kind: 'all' }),
      onOpenFiles: () => setFilesOpen(true),
      shareQrPage: showsShareQrPage(presentation),
      onToggleShareQrPage: toggleShareQrPage,
      onToggleShare: toggleShare,
    },
    /*
     * A compact workspace has no field on the stage to format — until one that
     * holds text is focused, and then this is the bar for it.
     *
     * «Holds text» rather than merely «is focused»: a picture with no caption
     * fills the stage like any other zone and has nothing to type into, and a
     * bar offered over it would be a bar aimed at whatever was edited last.
     */
    textToolbar: compact && !focusedText ? null : (
      <TextToolbar
        onInsertReference={() => setReferencesOpen(true)}
        onOptimizeImage={(assetId) => setOptimizeScope({ kind: 'asset', assetId })}
      />
    ),
    filmstrip: (
      <Filmstrip
        presentation={presentation}
        derived={derived}
        viewingDerivedId={viewedDerivedPage?.id ?? null}
        onMoveToSandbox={(slideId) => {
          const moved = run('move-slide-to-sandbox', (current) =>
            moveSlideToSandbox(current, slideId, HUMAN_EDIT),
          )
          if (moved || useEditorStore.getState().pendingDepositBreak?.label === 'move-slide-to-sandbox') {
            setSandboxOpen(true)
          }
        }}
        onSelectDerived={(pageId) =>
          setDerivedView(currentSlideId ? { id: pageId, from: currentSlideId } : null)
        }
        onSelectAuthored={() => setDerivedView(null)}
        onRequestDelete={(slide) => removeSlide(slide.id)}
        onRequestNewPage={setNewPage}
        // On a compact workspace the strip is the whole slide overview rather
        // than a column beside the stage, so its pages are drawn as big as the
        // panel allows. Same component, same commands.
        overview={compact}
        keyframes={showKeyframesStage || compactKeyframes}
      />
    ),
    stage: stageNode,
    inspector: inspectorNode,
    themeWorkspace: <ThemeWorkspace shell={compact ? 'compact' : 'desktop'} derivedPage={viewedDerivedPage !== null} />,
    ideas: <IdeasWindow open={ideasOpen} onClose={() => setIdeasOpen(false)} />,
    sandbox: (
      <SandboxWindow
        open={sandboxOpen}
        onClose={() => setSandboxOpen(false)}
        onRestoreSlide={(slideId) => {
          const restored = insertPage('restore-sandbox-slide', {}, (current, index) =>
            restoreSandboxSlide(current, { slideId, index, ...HUMAN_EDIT }),
          )
          if (restored) setSandboxOpen(false)
        }}
        onPlace={(item) => {
          // The sheet is the whole screen on a phone; the zone to press is
          // underneath it.
          setSandboxOpen(false)
          beginPlacement({ kind: 'sandbox', itemId: item.id })
        }}
      />
    ),
    placementBar: activePlacement ? (
      <div className="placement-bar" data-testid="placement-bar" role="status">
        <span>{placingImage ? 'Velg sonen der bildet skal settes inn.' : PLACEMENT_PROMPT}</span>
        <button
          type="button"
          className="btn btn--sm"
          onClick={cancelPlacement}
          data-testid="placement-cancel"
        >
          Avbryt
        </button>
      </div>
    ) : null,
    // The text list addresses *fields*; the stage focuses the field's own rect
    // — a zone, the slide's heading or a section's line — and hands the caret
    // to the one editor inside it the entry actually named.
    onEditText: (entry: TextTargetEntry) => {
      const field = activeFieldFor(entry.target)
      focusField(field.nodeId, field)
    },
    onStepPage: stepDeck,
    focus: {
      focused: focus !== null,
      magnified: isZoomed(zoom),
      onExit: exitFocus,
    },
    onShowShortcuts: () => setShortcutsOpen(true),
  }

  const Shell = compact ? CompactEditorShell : DesktopEditorShell

  return (
    <SlideRenderProvider
      value={{
        // Temaet slik scenen tegner det: et utkast fra temaeditoren vises straks.
        theme: (shown ?? presentation).theme,
        ...citationLabels,
        sectionColors,
        progress,
        logo,
        isStatic: false,
        // A citation is the shortest path to the source it stands for: one
        // reference opens on that reference, several open the list.
        onCitationClick: (referenceIds) => {
          setFocusedReference(referenceIds.length === 1 ? referenceIds[0] : null)
          setReferencesOpen(true)
        },
      }}
    >
      <DndContext
        sensors={sensors}
        collisionDetection={dropTargetUnderPointer}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => {
          setDragItemId(null)
          setDropTargets(new Set())
        }}
      >
        <Shell {...shellProps} />

        <DragOverlay dropAnimation={null}>
          {draggedItem && (
            <div className="drag-overlay" data-testid="drag-overlay">
              <div
                style={{
                  width: 480,
                  height: 270,
                  transform: 'scale(0.375)',
                  transformOrigin: 'top left',
                  pointerEvents: 'none',
                  // Dragged outside the slide, but still the accent of the
                  // section the current page belongs to.
                  ...pillTokenStyle(currentAccent),
                }}
              >
                <ZoneContentView content={draggedItem.content} />
              </div>
            </div>
          )}
        </DragOverlay>
      </DndContext>

      <ContextMenuHost />

      {splitOpen && selectedRect && contentSlide && selectedNodeId && (
        <SplitModal
          key={`split-${selectedNodeId}`}
          open={splitOpen}
          onOpenChange={setSplitOpen}
          targetRect={selectedRect}
          theme={presentation?.theme}
          targetLabels={breadcrumbLabels(contentSlide.root, selectedNodeId)}
          mode={selectedNode?.kind === 'split' ? 'edit' : 'create'}
          existingChildren={selectedNode?.kind === 'split' ? selectedNode.children : undefined}
          existingAxis={selectedNode?.kind === 'split' ? selectedNode.axis : undefined}
          existingWeights={selectedNode?.kind === 'split' ? selectedNode.weights : undefined}
          leafContent={selectedLeaf?.content ?? null}
          check={checkSplit}
          onApply={handleSplitApply}
        />
      )}


      <NewSectionModal
        open={newPage?.kind === 'section'}
        placement={newPagePlacement}
        onOpenChange={closeNewPage}
        onCreate={(title) => {
          const created = insertSection(title, newPage ?? {})
          if (created) setNewPageDialog(null)
          return created
        }}
      />

      <NewInteractiveModal
        open={newPage?.kind === 'interactive'}
        placement={newPagePlacement}
        onOpenChange={closeNewPage}
        onCreate={(source, name) => insertInteractive(source, name, newPage ?? {})}
      />

      <VideoDialog {...videoDialog} />

      <ReferenceModal
        open={referencesOpen}
        focusReferenceId={focusedReference}
        onOpenChange={(open) => {
          setReferencesOpen(open)
          if (!open) setFocusedReference(null)
        }}
      />
      <TemplateModal
        open={templatesOpen}
        onOpenChange={setTemplatesOpen}
        currentSlide={contentSlide}
        onApplyTemplate={createSlideFromTemplate}
      />
      {imageStep === 'intro' && depositCount > 0 && (
        <ImageDepositIntroModal
          expectedCount={depositCount}
          onGenerate={() => setImageStep('brief')}
          onEdit={() => setImageStep(null)}
        />
      )}
      {imageStep === 'brief' && (
        <ImageBriefModal
          onClose={() => setImageStep(null)}
          onDeposit={() => setImageStep('deposit')}
        />
      )}
      {imageStep === 'deposit' && <ImageDepositModal onClose={() => setImageStep(null)} />}
      <ShortcutsModal
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        onEditAutocorrect={() => {
          setShortcutsOpen(false)
          setAutocorrectOpen(true)
        }}
      />
      <AutocorrectModal open={autocorrectOpen} onOpenChange={setAutocorrectOpen} />
      {imageOpen && (
        <ImageUploadModal
          onOpenChange={(open) => setImageOpen(open ? imageOpen : false)}
          zoneNodeId={selectedNode?.kind === 'leaf' ? selectedNodeId : null}
          fillZone={imageOpen === 'zone'}
        />
      )}
      {optimizeScope && (
        <ImageOptimizeModal
          scope={optimizeScope}
          onOpenChange={(open) => {
            if (!open) setOptimizeScope(null)
          }}
          // The rewritten document is a save point of its own: the files it
          // stopped pointing at are only deleted once it is stored — and with
          // no controller to store it, they are not deleted at all. A save that
          // fails is only a delay, so the deletion is handed to whichever write
          // finally lands.
          save={() => autosaveRef.current?.flush() ?? Promise.resolve(false)}
          onceSaved={(task) => autosaveRef.current?.afterSave(task)}
        />
      )}
      <SaveConflictDialog
        open={conflicted && !conflictDeferred}
        title={presentation.title}
        onKeepCopy={keepConflictAsCopy}
        onOpenLatest={openLatestAfterConflict}
        onDismiss={() => setConflictDeferred(true)}
        dismissHint="Trykk «Tilbake» for å få valget igjen."
      />
      {filesOpen && (
        <FilesModal
          onOpenChange={setFilesOpen}
          // Det editoren har, lagres før serveren vurderer hva som er ubrukt.
          save={() => autosaveRef.current?.flush() ?? Promise.resolve(false)}
        />
      )}

      <Modal
        open={renameOpen}
        onOpenChange={setRenameOpen}
        title="Gi presentasjonen nytt navn"
        width={460}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setRenameOpen(false)}>
              Avbryt
            </button>
            <button
              type="button"
              className="btn btn--primary"
              data-testid="rename-presentation-confirm"
              onClick={() => {
                run('rename-presentation', (current) => setPresentationTitle(current, renameValue))
                setRenameOpen(false)
              }}
            >
              Lagre
            </button>
          </>
        }
      >
        <input
          className="input"
          value={renameValue}
          autoFocus
          data-testid="rename-presentation-input"
          onChange={(event) => setRenameValue(event.target.value)}
        />
      </Modal>

      {recovery?.kind === 'restorable' && (
        <RecoveryCopyDialog
          copy={recovery.copy}
          onRestore={restoreRecovery}
          onDiscard={() => void discardRecovery()}
        />
      )}
      <SaveConflictDialog
        open={recovery?.kind === 'conflict'}
        title={recovery?.copy.document.title ?? presentation.title}
        onKeepCopy={keepRecoveryAsCopy}
        onOpenLatest={discardRecovery}
      />

      <ConfirmDialog
        open={depositBreak !== null}
        title="Avslutte den automatiske bildeinnsettingen?"
        message="Denne endringen fjerner en av bildeplassene presentasjonen venter på. Da kan ikke bildene lenger legges inn samlet, og du må sette inn hvert bilde selv. Det kan ikke gjøres om."
        confirmLabel="Fortsett likevel"
        onConfirm={confirmDepositBreak}
        onCancel={cancelDepositBreak}
      />




    </SlideRenderProvider>
  )
}
