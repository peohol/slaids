/**
 * The deck, playing.
 *
 * One component behind both ways of watching a presentation:
 *
 *   PresentationPlayer
 *   ├─ PresentView            (local, in the editor: can be left with Esc)
 *   └─ SharedPresentationView (public, at /s/<token>: nothing to leave to)
 *
 * There is no second renderer and no second geometry. The pages come from
 * `deckPages`, which is the same list in both cases, and each page is drawn by
 * `DeckPageView` — so a shared deck cannot drift from the one its author sees.
 *
 * The public variant differs by what it is *not* given: no `onExit`, and it is
 * mounted with nothing else around it. Editor chrome is not hidden here, it is
 * simply somewhere this component has never known about.
 *
 * The page itself is the whole screen: no counter, no exit button, nothing
 * drawn over the slide. How far through the deck the audience is, is what the
 * progress indicator says; leaving is Escape, and only where there is somewhere
 * to leave to — the shared view passes no `onExit`, so the key does nothing
 * there.
 *
 * An interactive slide is the one page that can do more than be looked at.
 * Its cover is drawn like any page; what the player adds is the surface that
 * may start the app — and, while one runs, a lock every handler here checks
 * first. Keys, clicks and swipes belong to the app then, including Escape:
 * the way out of a running app is its own exit button, never a key the app
 * might have been using.
 *
 * En side med video er den andre (§ 26.1, 1A.3). Bare siden på skjermen får
 * avspillingskapabiliteten, så bare den kan montere en spiller, og et
 * sidebytte avmonterer den. YouTubes ramme kan holde tastaturfokuset, så på en
 * slik side står kontrollene fast under sliden, alltid tegnet og aldri over
 * spilleren: tilbake, neste og – i privat visning – avslutt er alltid ett
 * trykk unna, utenfor rammen.
 */

import { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../domain/constants'
import { autoplayVideoKeys, deckCharacters, deckPages, deckProgress, deckSectionColors, pageVideos, type DeckPage, type PageVideo } from '../../domain/pages'
import { citationLabelsFor } from '../../domain/references'
import type { DeckSource, VideoMedia } from '../../domain/types'
import { deckLogoLayout } from '../../domain/logo'
import { VIDEO_PROVIDER_LABELS, videoDisplayLabel, videoWatchUrl } from '../../domain/video'
import { isInteractiveRuntimeActive } from '../../state/interactiveRuntime'
import { InteractiveSlideSurface } from '../interactive/InteractiveSlideSurface'
import { SlideRenderProvider } from '../slide/SlideRenderContext'
import { DeckPageView } from '../slide/DeckPageView'
import { useFitScale } from '../slide/useFitScale'
import { useWebFonts } from '../useWebFonts'
import { useWorkspace } from '../workspace/WorkspaceContext'
import { Icon } from '../components/Icon'
import { usePlaybackCapability } from '../video/usePlaybackCapability'
import { VideoLargeView } from '../video/VideoLargeView'
import { VideoPlaybackProvider } from '../video/VideoPlayback'
import { externalPlayerNote } from '../video/VideoSurface'
import { canPlayInSlaids } from '../video/videoPlayers'
import { useMeshAnimation } from '../mesh/useMeshAnimation'
import { themeFontStacks } from '../../domain/fonts'
import { deckTransitions, playedTransition } from '../../domain/transitions'
import { PageTransitionStage } from './PageTransitionStage'
import { stepStateAt, stepTiming } from '../../domain/presentationSteps'
import { PageStepProvider, type PageStep as PageStepValue } from '../slide/SlideRenderContext'
import {
  canAdvance,
  canRetreat,
  clampCursor,
  cursorAt,
  navigate,
  pageStepCount,
  type Navigation,
  type NavigationCommand,
} from './presentationCursor'

/** Shorter than this is a tap, not a swipe. */
const SWIPE_THRESHOLD_PX = 48

/** How long the touch controls stay up before they get out of the way. */
const CONTROLS_HIDE_MS = 4000

/**
 * Things a press belongs to rather than to the deck.
 *
 * Links and buttons inside a page are the page's; the player's own controls
 * are the player's; and a running miniapp owns everything inside its frame.
 * Everything else is the slide, and a press on the slide is a page turn or a
 * request for the controls, depending on what is doing the pressing.
 */
const OWNS_ITS_PRESS =
  'a, button, [role="button"], .interactive-runtime, .present-controls, .video-surface, .video-large'

/**
 * Whether the press that just ended was somebody selecting text inside `host`.
 *
 * A slide's text is ordinary selectable text — an audience copies a quotation
 * out of a deck, and a presenter highlights a line while talking. The mouse-up
 * that finishes the drag arrives here as a click, and turning the page on it
 * would take the selection away in the same motion that made it.
 *
 * A plain click collapses whatever was selected before the event is dispatched,
 * so an ordinary press through text still turns the page; only a press that
 * *leaves something selected* is one that meant to select.
 */
function endedASelection(host: HTMLElement | null): boolean {
  const selection = window.getSelection()
  if (!host || !selection || selection.isCollapsed || selection.rangeCount === 0) return false
  if (selection.toString().trim() === '') return false
  return host.contains(selection.anchorNode)
}

/**
 * One page, and the one kind of page that may do more than be drawn.
 *
 * Keyed by the page, so turning to another slide unmounts the surface — and
 * with it any app that was running, which is the only way a page turn can
 * happen while one runs: not from here, but from the deck changing underneath.
 */
function PlayerPage({ page, step, stepFrom, scale }: PlayerPageProps) {
  if (page.kind === 'authored-slide' && page.slide.kind === 'interactive') {
    return (
      <InteractiveSlideSurface key={page.id} slide={page.slide} scale={scale}>
        <DeckPageView page={page} />
      </InteractiveSlideSurface>
    )
  }
  return (
    <PageStep page={page} step={step} stepFrom={stepFrom}>
      <DeckPageView page={page} />
    </PageStep>
  )
}

interface PlayerPageProps {
  page: DeckPage
  /**
   * Trinnet siden vises i (§ 24.1 F). Det er en del av elementet, ikke noe
   * siden leser fra spilleren, så en side som tegnes på nytt – også den som
   * er på vei ut under en sideovergang – viser trinnet den ble tegnet med.
   */
  step: number
  /** Trinnet siden kom fra når den nettopp tok ett trinn, ellers `null`: da er endringen momentan. */
  stepFrom: number | null
  scale: number
}

/**
 * Gir én side sitt presentasjonstrinn gjennom `PageStepProvider`.
 *
 * Bare en side med trinn får det; alle andre tegnes nøyaktig som før.
 * Tilstanden regnes ut av sliden og trinnummeret alene, så det publikum ser
 * aldri avhenger av hvilke animasjoner som rakk å spilles. Et trinnskifte
 * bytter bare stil på sonene – siden monteres ikke på nytt, så en mesh-
 * gradient i den løper videre.
 */
function PageStep({ page, step, stepFrom, children }: Omit<PlayerPageProps, 'scale'> & { children: React.ReactNode }) {
  const slide = page.kind === 'authored-slide' && pageStepCount(page) > 0 ? page.slide : null
  const value = useMemo((): PageStepValue | null => {
    if (!slide) return null
    return {
      state: stepStateAt(slide, step),
      timing: stepFrom === null ? EMPTY_TIMING : stepTiming(slide, stepFrom, step),
    }
  }, [slide, step, stepFrom])
  return <PageStepProvider value={value}>{children}</PageStepProvider>
}

const EMPTY_TIMING: ReadonlyMap<string, number> = new Map()

/** Hvilken rolle en side har i scenen: den som vises, eller den som er på vei ut under en overgang. */
export type PlayerPageRole = 'current' | 'leaving'

/**
 * Tegn én side i et gitt trinn. Sideovergangen tegner den utgående siden med
 * `'leaving'`: bare tegningen og trinntilstanden, uten miniappflate og uten
 * animasjon, så det aldri finnes to sider som kan starte noe (§ 24.1 B).
 */
export function renderPlayerPage(
  page: DeckPage,
  step: number,
  role: PlayerPageRole,
  options: { stepFrom?: number | null; scale: number },
): React.ReactNode {
  // Sidens beholder er felles for begge roller, så testkrokene i § 24.1 K finnes alltid.
  return (
    <div className="present__page" data-role={role} inert={role === 'leaving' ? true : undefined}>
      {role === 'leaving' ? (
        // Uten avspillingskapabilitet: den utgående siden kan aldri starte en spiller.
        <VideoPlaybackProvider value={null}>
          <PageStep page={page} step={step} stepFrom={null}>
            <DeckPageView page={page} />
          </PageStep>
        </VideoPlaybackProvider>
      ) : (
        <PlayerPage page={page} step={step} stepFrom={options.stepFrom ?? null} scale={options.scale} />
      )}
    </div>
  )
}

/**
 * Redusert bevegelse gjør trinnskiftene momentane (stilarket setter varigheten
 * til 0), og da er det heller ingen animasjon å melde.
 */
function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Den lengste trinnanimasjonen i et trinnskifte, i ms. */
function longestStepMs(page: DeckPage | undefined, from: number, to: number): number {
  if (page?.kind !== 'authored-slide') return 0
  return Math.max(0, ...stepTiming(page.slide, from, to).values())
}

/**
 * Markøren og siste bevegelse. Sidelisten følger med i hver kommando, så en
 * kommando alltid regnes mot dekket slik det er når den kommer – også når
 * mange kommer raskt etter hverandre.
 */
function navigationReducer(
  state: Navigation,
  action: { command: NavigationCommand; pages: readonly DeckPage[] },
): Navigation {
  const next = navigate(state.cursor, action.command, action.pages)
  return next.motion.kind === 'none' && next.cursor === state.cursor ? state : next
}

export interface PresentationPlayerProps {
  deck: DeckSource
  /** The share link, when sharing is on: what the derived QR page points at. */
  shareUrl?: string | null
  startIndex?: number
  /**
   * `null` in the public view: there is nowhere to go back to. Called with the
   * id of the last authored slide the audience was shown, so the editor can
   * return to exactly that slide rather than wherever it was before presenting.
   */
  onExit?: ((lastSlideId: string) => void) | null
}

export function PresentationPlayer({
  deck,
  shareUrl = null,
  startIndex = 0,
  onExit = null,
}: PresentationPlayerProps) {
  const pages = useMemo(
    () => deckPages(deck, { shareUrl }),
    [deck, shareUrl],
  )
  const progress = useMemo(
    () => deckProgress(pages),
    [pages],
  )
  const sectionColors = useMemo(() => deckSectionColors(pages), [pages])
  const citationLabels = useMemo(() => citationLabelsFor(deck), [deck])
  const [navigation, dispatch] = useReducer(navigationReducer, null, () => ({
    cursor: cursorAt(startIndex, pages),
    motion: { kind: 'none' } as const,
  }))
  const hostRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const scale = useFitScale(stageRef, 1)
  // Den aktive siden spiller av animerte mesh-gradienter (§ 14.2, etappe 3).
  useMeshAnimation(stageRef)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const workspace = useWorkspace()
  /*
   * Two questions, and they have different answers.
   *
   * **Are the controls drawn?** On a small surface, yes. With a finger there
   * are no keys at all, and in a narrow window the audience is as likely to be
   * looking for a way out as for a way forward — so a way forward, a way back
   * and a way out are on screen. On a roomy desktop nothing is drawn over the
   * slide, which is the presentation Slaids has always given.
   *
   * **Does a press on the slide mean "show me the controls"?** Only with a
   * finger. A click is the fastest way through a deck and always has been, and
   * a mouse in a small window is still a mouse: taking its click away to
   * toggle a bar it can already see would be answering the first question with
   * the second one's answer.
   */
  const controlsDrawn = workspace.compact || workspace.coarse
  const pressRevealsControls = workspace.coarse
  const [controlsVisible, setControlsVisible] = useState(true)
  const hideAt = useRef(0)

  // Samme regel som i editoren: skriftene lastes for tegnene sidene tegner.
  const fontStacks = useMemo(() => themeFontStacks(deck.theme), [deck.theme])
  const deckText = useMemo(() => deckCharacters(deck, pages), [deck, pages])
  useWebFonts(fontStacks, deckText)

  // A page can disappear under the viewer: the reference slides are recomputed
  // on every edit, and the QR page goes when sharing is turned off.
  const cursor = clampCursor(navigation.cursor, pages)
  const current = cursor.page
  const stepCountHere = pageStepCount(pages[current])
  // Only authored slides exist in `presentation.slides` for the editor to
  // return to — a derived page (a reference slide, the QR page) has no slide
  // of its own, so leaving from one of those hands back the last authored
  // slide before it, which is always the deck's last one: authored slides are
  // exactly the pages before the derived ones.
  const lastAuthoredSlideId = deck.slides[Math.min(current, deck.slides.length - 1)].id

  /** All navigasjon: én kommando, én ny markør (`navigate`). */
  const go = useCallback((command: NavigationCommand) => dispatch({ command, pages }), [pages])
  const motion = navigation.motion
  // Trinnet siden kom fra, når den nettopp tok ett trinn: det er bare da noe animeres.
  const stepFrom =
    motion.kind === 'step' && motion.page === current && motion.to === cursor.step && Math.abs(motion.from - motion.to) === 1
      ? motion.from
      : null

  /*
   * Mens en trinnanimasjon pågår, sier `data-animating` det, så en test kan
   * vente på ro i stedet for en fast pause. Selve animasjonen er CSS mot
   * måltilstanden og trenger ingen klokke; dette er bare et flagg.
   */
  const stepMs = useMemo(
    () => (stepFrom === null || prefersReducedMotion() ? 0 : longestStepMs(pages[current], stepFrom, cursor.step)),
    [pages, current, cursor.step, stepFrom],
  )
  const [settled, setSettled] = useState<Navigation | null>(null)
  useEffect(() => {
    if (stepMs <= 0) return
    const timer = window.setTimeout(() => setSettled(navigation), stepMs)
    return () => window.clearTimeout(timer)
  }, [navigation, stepMs])
  const stepAnimating = stepMs > 0 && settled !== navigation
  /** Overgangen som spilles nå (§ 24.1 B), meldt av sideovergangen. */
  const [transition, setTransition] = useState<'crossfade' | 'fade-through' | null>(null)
  const transitions = useMemo(() => deckTransitions(deck, pages), [deck, pages])
  const transitionBetween = useCallback(
    (from: number, to: number) => playedTransition(pages, transitions, from, to),
    [pages, transitions],
  )
  const renderPage = useCallback(
    (shownPage: DeckPage, shownStep: number, role: PlayerPageRole) =>
      renderPlayerPage(shownPage, shownStep, role, { stepFrom: role === 'current' ? stepFrom : null, scale }),
    [stepFrom, scale],
  )

  /** Put the controls up, and start the clock that takes them down again. */
  const showControls = useCallback(() => {
    setControlsVisible(true)
    hideAt.current = Date.now() + CONTROLS_HIDE_MS
  }, [])

  /*
   * The controls get out of the way by themselves, and a press brings them
   * back — which is why only a surface that *has* that press hides them. With
   * a mouse the press is a page turn, so there would be nothing to bring them
   * back with, and hiding them would simply lose them.
   *
   * One timer polling a deadline rather than a timeout restarted on every
   * press: a press during the countdown only moves the deadline, so nothing is
   * cleared, rescheduled or left dangling.
   */
  useEffect(() => {
    if (!pressRevealsControls) return
    hideAt.current = Date.now() + CONTROLS_HIDE_MS
    const timer = window.setInterval(() => {
      if (hideAt.current !== 0 && Date.now() >= hideAt.current) setControlsVisible(false)
    }, 500)
    return () => window.clearInterval(timer)
  }, [pressRevealsControls])

  const page = pages[current]
  const pageId = page?.id ?? null
  // En side med en video å spille fester kontrollene under sliden; se filkommentaren.
  const docked = page ? pageVideos(page).length > 0 : false

  /*
   * Én aktivering per besøk på en side: det forfatterens automatiske start
   * telles mot. Å komme tilbake til en side er et nytt besøk, som starter
   * videoen fra det lagrede startpunktet, ikke der den sist ble stoppet.
   */
  const [visit, setVisit] = useState({ pageId, count: 1 })
  if (visit.pageId !== pageId) setVisit({ pageId, count: visit.count + 1 })
  const activation = pageId === null ? null : `${pageId}:${visit.count}`
  const [large, setLarge] = useState<{ video: VideoMedia; key: string; activation: string | null } | null>(null)
  const [notice, setNotice] = useState<{ text: string; activation: string | null } | null>(null)
  // Begge hører til besøket de ble laget i; et sidebytte lar dem ligge igjen.
  const largeHere = large?.activation === activation ? large : null
  const noticeHere = notice?.activation === activation ? notice.text : null
  const largeOpen = largeHere !== null
  const openLarge = useCallback(
    (video: VideoMedia, key: string) => setLarge({ video, key, activation }),
    [activation],
  )
  const notifyVideo = useCallback((text: string) => setNotice({ text, activation }), [activation])
  /*
   * Videoer som er for små til å betjenes der de står. Knappene deres står da i
   * kontrollinjen under sliden, i full størrelse, i stedet for å krympe med
   * sliden. Også dette hører til besøket.
   */
  const [cramped, setCramped] = useState<{ activation: string | null; entries: readonly PageVideo[] }>({
    activation: null,
    entries: [],
  })
  const reportCramped = useCallback(
    (key: string, video: VideoMedia | null) =>
      setCramped((currentCramped) => {
        const entries = currentCramped.activation === activation ? currentCramped.entries : []
        const existing = entries.find((entry) => entry.key === key)
        if (existing?.video === video || (!existing && !video)) {
          return currentCramped.activation === activation ? currentCramped : { activation, entries }
        }
        const others = entries.filter((entry) => entry.key !== key)
        return { activation, entries: video ? [...others, { key, video }] : others }
      }),
    [activation],
  )
  const autoplayKeys = useMemo(() => (page ? autoplayVideoKeys(page) : []), [page])
  const autoplayProviders = useMemo(
    () => [
      ...new Set(
        pages.flatMap((each) =>
          pageVideos(each)
            .filter((entry) => entry.video.playback.autoplay)
            .map((entry) => entry.video.source.provider),
        ),
      ),
    ],
    [pages],
  )
  const playback = usePlaybackCapability({
    activation,
    autoplayKeys,
    autoplayProviders,
    openLarge,
    largeOpen,
    notify: notifyVideo,
    reportCramped,
  })
  // I sidens rekkefølge, så knappene står slik videoene gjør.
  const crampedHere = useMemo(() => {
    if (!page || cramped.activation !== activation) return []
    return pageVideos(page).filter((entry) => cramped.entries.some((each) => each.key === entry.key))
  }, [activation, cramped, page])
  const closeLarge = useCallback(() => setLarge(null), [])
  const playerNoteId = useId()
  // Hva «Spill av» i linja laster, synlig før seeren har valgt det – ikke bare som verktøytips.
  const playableHere = crampedHere.filter((entry) => canPlayInSlaids(entry.video.source, playback.playerOrigin))
  const playerNote =
    playableHere.length > 0
      ? externalPlayerNote(
          playback,
          playableHere.map((entry) => entry.video.source.provider),
        )
      : null

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // A running miniapp owns the keyboard. Not prevented either: a key that
      // reaches here while the app runs is one pressed on Slaids' own exit
      // button, and Space or Enter there has to stay a press on that button.
      if (isInteractiveRuntimeActive()) return
      // Mellomrom og Enter på en knapp eller lenke er et trykk på den, ikke et sidebytte.
      const owner = event.target instanceof Element ? event.target.closest(OWNS_ITS_PRESS) : null
      if (owner && (event.key === ' ' || event.key === 'Enter')) return
      if (largeOpen) {
        if (event.key === 'Escape') {
          event.preventDefault()
          setLarge(null)
        }
        return
      }
      switch (event.key) {
        case 'ArrowRight':
        case 'PageDown':
        case ' ':
          event.preventDefault()
          go('next')
          break
        case 'ArrowLeft':
        case 'PageUp':
          event.preventDefault()
          go('prev')
          break
        case 'Home':
          event.preventDefault()
          go('first')
          break
        case 'End':
          event.preventDefault()
          go('last')
          break
        case 'Escape':
          if (!onExit) return
          event.preventDefault()
          onExit(lastAuthoredSlideId)
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, onExit, lastAuthoredSlideId, largeOpen])

  return (
    <div
      className="present"
      data-testid="present-view"
      // Where in the deck the audience is, without drawing it: the progress
      // indicator is what says that on screen now. Kept as data so a test can
      // still follow a page turn without a counter having to exist for it.
      data-page={current + 1}
      data-page-count={pages.length}
      // Trinnet på siden (0 = utgangstilstanden) og hvor mange den har (§ 24.1 K).
      data-step={cursor.step}
      data-step-count={stepCountHere}
      data-animating={stepAnimating || transition !== null ? '' : undefined}
      data-transition={transition ?? undefined}
      data-docked={docked ? '' : undefined}
      ref={hostRef}
      onClick={(event) => {
        if (isInteractiveRuntimeActive()) return
        // Links and buttons inside a page (reference URLs, rich-text links)
        // must not also advance the deck.
        if ((event.target as Element).closest(OWNS_ITS_PRESS)) return
        // Text somebody has just highlighted is not a request for the next page.
        if (endedASelection(hostRef.current)) return
        /*
         * A press on empty space means different things to different hands.
         * With a mouse it is the fastest way through a deck and always has
         * been. With a finger it is just as likely to be somebody steadying
         * the phone, and the deck jumping a page for it is a nuisance — so
         * there it asks for the controls instead, and the controls turn the
         * page.
         */
        if (pressRevealsControls) {
          if (controlsVisible) setControlsVisible(false)
          else showControls()
          return
        }
        go('next')
      }}
      onTouchStart={(event) => {
        if (isInteractiveRuntimeActive()) return
        const touch = event.touches[0]
        // A swipe that starts on a link, a button or a running app is that
        // element's gesture, never a page turn.
        const from = event.target instanceof Element ? event.target.closest(OWNS_ITS_PRESS) : null
        touchStart.current = touch && !from ? { x: touch.clientX, y: touch.clientY } : null
      }}
      onTouchEnd={(event) => {
        const start = touchStart.current
        touchStart.current = null
        if (isInteractiveRuntimeActive()) return
        const touch = event.changedTouches[0]
        if (!start || !touch) return
        const dx = touch.clientX - start.x
        // A mostly-vertical drag is a scroll gesture, not a page turn.
        if (Math.abs(dx) < SWIPE_THRESHOLD_PX) return
        if (Math.abs(dx) < Math.abs(touch.clientY - start.y)) return
        go(dx < 0 ? 'next' : 'prev')
      }}
    >
      <SlideRenderProvider
        value={{
          theme: deck.theme,
          ...citationLabels,
          sectionColors,
          progress,
          logo: deckLogoLayout(deck),
          isStatic: true,
        }}
      >
        <VideoPlaybackProvider value={playback}>
          <div className="present__stage" ref={stageRef}>
            <div
              className="present__slide"
              style={{ width: SLIDE_WIDTH * scale, height: SLIDE_HEIGHT * scale }}
            >
              <div
                style={{
                  width: SLIDE_WIDTH,
                  height: SLIDE_HEIGHT,
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left',
                }}
              >
                <PageTransitionStage
                  page={page}
                  step={cursor.step}
                  motion={motion}
                  renderPage={renderPage}
                  transitionBetween={transitionBetween}
                  onTransitionChange={setTransition}
                />
              </div>
            </div>
          </div>
          {largeHere && <VideoLargeView video={largeHere.video} playKey={largeHere.key} onClose={closeLarge} />}
        </VideoPlaybackProvider>
      </SlideRenderProvider>

      {(controlsDrawn || docked) && (
        <div
          className={docked ? 'present-controls present-controls--docked' : 'present-controls'}
          data-testid="present-controls"
          data-visible={docked || controlsVisible ? '' : undefined}
          // The controls are their own surface: pressing one must not also be
          // a press on the slide underneath it.
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className="present-controls__btn"
            data-testid="present-prev"
            aria-label="Forrige side"
            disabled={!canRetreat(cursor, pages)}
            onClick={() => {
              go('prev')
              showControls()
            }}
          >
            <Icon name="chevron-left" size={22} />
          </button>
          <span className="present-controls__count" data-testid="present-counter">
            {current + 1} / {pages.length}
          </span>
          {docked && crampedHere.length > 0 && (
            <span className="present-controls__videos" data-testid="present-videos">
              {crampedHere.map((entry) =>
                playableHere.includes(entry) ? (
                  <button
                    key={entry.key}
                    type="button"
                    className="present-controls__video"
                    data-testid="present-video-play"
                    aria-describedby={playerNote ? playerNoteId : undefined}
                    onClick={() => {
                      playback.allowExternal(entry.video.source.provider)
                      openLarge(entry.video, entry.key)
                    }}
                  >
                    <Icon name="play" size={16} />
                    <span className="present-controls__video-label">Spill av «{videoDisplayLabel(entry.video)}»</span>
                  </button>
                ) : (
                  <a
                    key={entry.key}
                    className="present-controls__video"
                    data-testid="present-video-open"
                    href={videoWatchUrl(entry.video)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Icon name="external" size={16} />
                    <span className="present-controls__video-label">
                      Åpne «{videoDisplayLabel(entry.video)}» i {VIDEO_PROVIDER_LABELS[entry.video.source.provider]}
                    </span>
                  </a>
                ),
              )}
            </span>
          )}
          {docked && playerNote && (
            <span className="present-controls__note" id={playerNoteId} data-testid="present-video-note">
              {playerNote}
            </span>
          )}
          {docked && noticeHere && (
            <span className="present-controls__notice" role="status" data-testid="present-notice">
              {noticeHere}
            </span>
          )}
          <button
            type="button"
            className="present-controls__btn"
            data-testid="present-next"
            aria-label="Neste side"
            disabled={!canAdvance(cursor, pages)}
            onClick={() => {
              go('next')
              showControls()
            }}
          >
            <Icon name="chevron-right" size={22} />
          </button>
          {onExit && (
            <button
              type="button"
              className="present-controls__btn present-controls__btn--exit"
              data-testid="present-exit"
              onClick={() => onExit(lastAuthoredSlideId)}
            >
              <Icon name="close" size={20} /> Avslutt
            </button>
          )}
        </div>
      )}
    </div>
  )
}
