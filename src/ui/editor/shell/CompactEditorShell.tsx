/**
 * The editor where there is only room for one thing at a time.
 *
 * The rule the whole layout follows: **the slide is the largest thing on
 * screen**, and exactly one panel may take room from it. Pressing the tab that
 * is already open closes it, which is how the stage gets the whole screen back
 * — there is no separate "focus the slide" control to go looking for, because
 * closing the panel is that control. The one exception is the slide overview,
 * which is navigation rather than a side panel: it covers the body outright,
 * because choosing among twenty pages is not helped by seeing a sliver of one.
 *
 * Landscape and portrait are the same React tree placed differently by CSS:
 * landscape floats the panel over the right of the stage, portrait stacks it
 * underneath. Rotating a phone therefore moves boxes and remounts nothing —
 * the selected slide, the selected zone, the undo history and any half-typed
 * field are all where they were, because none of them lives here.
 *
 * The slide area is also the deck's own navigation: one finger across it turns
 * the page, two fingers magnify it, and one finger that stays put opens the
 * field under it. All three are pointer gestures (see `stageGestures.ts`), and
 * the swipe is the one that lives here — so every kind of page — a slide, a
 * section, a miniapp's cover, a generated reference page — can be swiped away
 * from without any of them knowing about it.
 *
 * The floating tool windows (Ideas, the sandbox) are the same components the
 * desktop uses; `FloatingWindow` itself becomes a sheet on a compact
 * workspace. Opening one closes the panel, and opening the panel closes them,
 * which is the whole of the one-at-a-time rule.
 */

import { useEffect, useId, useRef } from 'react'
import { useEditorStore } from '../../../state/store'
import { Icon } from '../../components/Icon'
import { CompactContentList } from '../compact/CompactContentList'
import { CompactTabBar } from '../compact/CompactTabBar'
import { CompactTopBar } from '../compact/CompactTopBar'
import { CompactToolsPanel } from '../compact/CompactToolsPanel'
import { useStageGestures } from '../stageGestures'
import { useThemeWorkspace } from '../theme/themeWorkspaceStore'
import {
  compactPanelOnScreen,
  modeForPanel,
  type CompactPanel,
  type EditorShellProps,
} from './editorShell'

const PANEL_TITLES: Record<CompactPanel, string> = {
  slides: 'Slides',
  content: 'Tekst på denne sliden',
  zone: 'Soner',
  tools: 'Verktøy',
}

/** The overview is navigation, so it takes the screen rather than a corner. */
const FULL_HEIGHT_PANELS: ReadonlySet<CompactPanel> = new Set<CompactPanel>(['slides'])

export function CompactEditorShell(props: EditorShellProps) {
  const { ideasOpen, sandboxOpen, setIdeasOpen, setSandboxOpen, compactPanel, setCompactPanel } =
    props.panels
  const focus = props.focus
  const mode = useEditorStore((state) => state.mode)
  const setMode = useEditorStore((state) => state.setMode)
  const zoneModeAvailable = useEditorStore((state) => state.currentContentSlide() !== null)
  const panelTitleId = useId()

  /*
   * One big surface at a time, derived rather than synchronised: while a tool
   * window is up the panel is simply not showing, and closing the window
   * brings back the panel the user last chose. Zone mode *is* the zone panel,
   * however the mode was reached — see `compactPanelOnScreen`.
   */
  const panel = compactPanelOnScreen({
    chosen: compactPanel,
    mode,
    zoneModeAvailable,
    toolWindowOpen: ideasOpen || sandboxOpen,
  })

  /*
   * Every way to open or close a panel — a tab, the panel's own ×, a tab
   * pressed a second time — sets the mode with it, so closing the zone panel
   * never leaves zone outlines on a slide with no panel for them.
   */
  const openPanel = (next: CompactPanel | null): void => {
    setMode(modeForPanel(next))
    if (next !== null) {
      setIdeasOpen(false)
      setSandboxOpen(false)
      // A panel takes the very room the writing surface needs, so the focused
      // field is left before it opens rather than kept behind it.
      if (focus.focused) focus.onExit()
    }
    setCompactPanel(next)
  }

  const otherSurface = panel !== null || ideasOpen || sandboxOpen
  useOneLargeSurface(otherSurface, () => {
    openPanel(null)
    setIdeasOpen(false)
    setSandboxOpen(false)
  })

  /*
   * The deck, one finger at a time.
   *
   * A flick to the left goes on through the deck and one to the right goes
   * back, the way every carousel and every reader on a phone behaves — so the
   * travel is the *opposite* of the step: dragging the page leftwards brings
   * the next one in from the right. It is the same direction presentation mode
   * has, because there is no reason for the two to disagree.
   *
   * Off while the view is magnified — a hand on a zoomed slide is inspecting
   * it, and the same drag has to pan — and off while a field is focused, where
   * the page is a writing surface and a drag is a selection. Everything else
   * the gesture refuses to touch (controls, links, a running miniapp) it
   * refuses for everyone; see `OWNS_ITS_GESTURE`.
   */
  const swipe = useStageGestures({
    enabled: !focus.focused && !focus.magnified,
    onSwipe: (direction) => props.onStepPage(-direction),
  })

  return (
    <>
      <div
        className="editor editor--compact"
        data-testid="editor"
        data-shell="compact"
        data-fonts={props.fontState}
        data-panel={panel ?? 'none'}
        data-mode={mode}
        data-focus={focus.focused ? 'zone' : 'slide'}
      >
        <CompactTopBar toolbar={props.toolbar} />

        <div className="editor__body compact-body">
          <div
            className="compact-stage"
            data-testid="compact-stage"
            // Which page the stage is showing. A derived page has no authored
            // slide behind it, so it has no id here either.
            data-slide-id={props.slide?.id ?? ''}
            onPointerDown={swipe.onPointerDown}
            /*
             * While one field is the writing surface, the space around it does
             * not take the caret away.
             *
             * The browser moves focus on `mousedown`, and the letterbox, the
             * card's padding and the page behind the field are all one press
             * away from the text. On touch that press is the *same* one that
             * opened the field: the synthesised mouse event arrives after the
             * finger lifts, by which time the field has been re-laid out
             * several times larger and the fingertip may well be beside the
             * text rather than in it. Preventing the default here is what the
             * toolbar's own buttons already do for the same reason — and a
             * press that lands *in* the text is left alone, so tapping to move
             * the caret works exactly as it does anywhere else.
             */
            onMouseDown={(event) => {
              if (!focus.focused) return
              const target = event.target
              if (target instanceof Element && target.closest('[contenteditable="true"]')) return
              event.preventDefault()
            }}
          >
            {props.stage}
            <StageControls focus={focus} />
          </div>

          {panel && (
            <section
              className="compact-panel"
              data-testid="compact-panel"
              data-panel={panel}
              data-full={FULL_HEIGHT_PANELS.has(panel) ? '' : undefined}
              aria-labelledby={panelTitleId}
            >
              <header className="compact-panel__head">
                <h2 className="compact-panel__title" id={panelTitleId}>
                  {PANEL_TITLES[panel]}
                </h2>
                <button
                  type="button"
                  className="btn btn--ghost btn--icon touch-target"
                  onClick={() => openPanel(null)}
                  aria-label={`Lukk ${PANEL_TITLES[panel].toLowerCase()}`}
                  data-testid="compact-panel-close"
                >
                  <Icon name="close" />
                </button>
              </header>
              <div
                className="compact-panel__body"
                onClick={(event) => {
                  if (panel !== 'slides') return
                  const target = event.target instanceof Element ? event.target : null
                  // An authored slide navigates from its whole handle (the
                  // number row too); a generated page from its thumbnail.
                  if (target?.closest('.filmstrip__handle, .filmstrip__thumb, .filmstrip-junction__time')) openPanel(null)
                }}
              >
                {panel === 'slides' && props.filmstrip}
                {panel === 'content' && (
                  <CompactContentList slide={props.slide} onEdit={props.onEditText} />
                )}
                {panel === 'zone' && props.inspector}
                {panel === 'tools' && (
                  <CompactToolsPanel
                    toolbar={props.toolbar}
                    onOpenIdeas={() => setIdeasOpen(true)}
                    onOpenSandbox={() => setSandboxOpen(true)}
                    onShowShortcuts={props.onShowShortcuts}
                  />
                )}
              </div>
            </section>
          )}
        </div>

        {/*
          Temaflatens fanerekk står alltid her, også når et panel er oppe, så
          temavalgene alltid kan nås. Bare mens et felt skrives i, viker den for
          tastaturet. Den skjules da, men blir stående, så den er der med sin
          målte høyde igjen idet skrivingen slutter, og ikke glir inn på nytt.
        */}
        <div className="compact-theme-slot" hidden={focus.focused}>
          {props.themeWorkspace}
        </div>

        {props.textToolbar}

        <CompactTabBar
          panel={panel}
          onSelect={openPanel}
          sandboxCount={props.toolbar.sandboxCount}
        />
      </div>

      {props.placementBar}
      {props.ideas}
      {props.sandbox}
    </>
  )
}

/**
 * Én stor flate om gangen, mellom temaflaten og panelene: temaflaten står
 * alltid som en sammenfoldet fanerekk, men folder personen den ut, lukkes
 * panelet og verktøyvinduene, og åpner personen et panel, foldes temaflaten
 * sammen. Det som ble åpnet sist, vinner.
 */
function useOneLargeSurface(otherOpen: boolean, closeOthers: () => void): void {
  const unfolded = useThemeWorkspace((state) => state.open && !state.collapsed)
  const collapse = useThemeWorkspace((state) => state.collapse)
  // Når skallet bygges (et nettbrett snus over grensen), regnes panelet som
  // nettopp åpnet: det personen valgte i det kompakte skallet, står.
  const previous = useRef({ otherOpen: false })

  useEffect(() => {
    const before = previous.current
    previous.current = { otherOpen }
    if (!unfolded || !otherOpen) return
    if (!before.otherOpen) collapse()
    else closeOthers()
  }, [unfolded, otherOpen, collapse, closeOthers])
}

/**
 * The one control the stage ever draws.
 *
 * A focused field is a mode, not a rung of a ladder, so what it needs is a way
 * out and nothing else: one × in the corner that stops the typing, drops the
 * focused view and brings the whole page back, all at once. Getting *in* is
 * the long press on the field itself, which is why there is no matching button
 * for it here.
 *
 * A magnification taken on the whole page is the one other thing a press can
 * undo, and it is only ever offered when nothing is focused — the × already
 * covers it otherwise.
 */
function StageControls({ focus }: { focus: EditorShellProps['focus'] }) {
  if (focus.focused) {
    return (
      <button
        type="button"
        className="compact-stage-exit touch-target"
        onClick={focus.onExit}
        aria-label="Lukk sonen og vis hele sliden"
        data-testid="compact-stage-exit"
      >
        <Icon name="close" size={18} />
      </button>
    )
  }

  if (!focus.magnified) return null

  return (
    <div className="compact-stage-controls" data-testid="compact-stage-controls">
      <button
        type="button"
        className="btn btn--sm touch-target"
        onClick={focus.onExit}
        data-testid="compact-stage-reset-zoom"
      >
        <Icon name="collapse" size={16} /> Nullstill zoom
      </button>
    </div>
  )
}
