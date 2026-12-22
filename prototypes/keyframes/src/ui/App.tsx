import { useEffect, useMemo, useRef } from 'react'
import { themeFontStacks } from '../../../../src/domain/fonts'
import { deckLogoLayout } from '../../../../src/domain/logo'
import { zoneShadow } from '../../../../src/domain/metrics'
import { deckPages, deckProgress, deckSectionColors } from '../../../../src/domain/pages'
import type { SlideTitleStyle, TitledCardStyle } from '../../../../src/domain/constants'
import { AssetSourceProvider } from '../../../../src/state/assetSource'
import { ContextMenuHost } from '../../../../src/ui/components/ContextMenuHost'
import { useContextMenu } from '../../../../src/ui/components/contextMenu'
import { Icon } from '../../../../src/ui/components/Icon'
import { isPressOnOwner } from '../../../../src/ui/components/pressOwner'
import { TooltipProvider } from '../../../../src/ui/components/Tooltip'
import { SlideRenderProvider, type SlideRenderValue } from '../../../../src/ui/slide/SlideRenderContext'
import { useWebFonts } from '../../../../src/ui/useWebFonts'
import { prototypeAssets } from '../model/deck'
import { elementsOf } from '../model/elements'
import type { Playback } from '../model/playback'
import { framesOf, slideOf, usePrototype } from '../store'
import { ElementsPanel } from './ElementsPanel'
import { Guide } from './Guide'
import { Present } from './Present'
import { Stage, stopHere } from './Stage'
import { Strip } from './Strip'
import { Workspace } from './Workspace'

const CARD_STYLES: readonly { value: TitledCardStyle; label: string }[] = [
  { value: 'joined', label: 'Sammenhengende' },
  { value: 'tab', label: 'Fane' },
  { value: 'floating', label: 'Svevende' },
]
const TITLE_STYLES: readonly { value: SlideTitleStyle; label: string }[] = [
  { value: 'edge-pill', label: 'Pille ut til kanten' },
  { value: 'pill', label: 'Pille' },
  { value: 'text', label: 'Ren tekst' },
]

export function App() {
  const deck = usePrototype((state) => state.doc.deck)
  const presenting = usePrototype((state) => state.presenting)
  const player = useRef<Playback | null>(null)
  const value = useMemo((): SlideRenderValue => {
    const pages = deckPages(deck)
    return {
      theme: deck.theme,
      numbering: new Map(),
      sectionColors: deckSectionColors(pages),
      progress: deckProgress(pages),
      logo: deckLogoLayout(deck),
      isStatic: true,
    }
  }, [deck])
  useWebFonts(useMemo(() => themeFontStacks(deck.theme), [deck.theme]))
  useKeys(player)

  return (
    <TooltipProvider>
      <AssetSourceProvider value={prototypeAssets}>
        <SlideRenderProvider value={value}>
          <ShadowRules shadow={zoneShadow(deck.theme)} />
          <div className="editor kf-editor">
            <TopBar />
            <div className="editor__body">
              <Strip />
              <Stage playerRef={player} />
              <ElementsPanel />
            </div>
            <Workspace />
          </div>
          {presenting && <Present />}
          <Guide />
          <ContextMenuHost />
        </SlideRenderProvider>
      </AssetSourceProvider>
    </TooltipProvider>
  )
}

/**
 * Temaets skygge på delene som får sin egen mens tittelpanelet beveger seg, og
 * på tittelpiller med lag. Dekkevnen i den er en variabel som må løses på delen
 * selv, så den kan ikke arves som en ferdig verdi.
 */
function ShadowRules({ shadow }: { shadow: string }) {
  return (
    <style>{`
      .kf-slide [data-kf-down] [data-titled-style='joined'] > :is(.card-header:not(.surface--layered), .card-body) { box-shadow: ${shadow} !important; }
      .kf-slide [data-kf] .title-pill.surface--layered { box-shadow: ${shadow} !important; }
    `}</style>
  )
}

function TopBar() {
  const theme = usePrototype((state) => state.doc.deck.theme)
  const title = usePrototype((state) => state.doc.deck.title)
  const canUndo = usePrototype((state) => state.past.length > 0)
  const canRedo = usePrototype((state) => state.future.length > 0)
  const { setTheme, undo, redo, reset, set } = usePrototype.getState()
  return (
    <header className="toolbar">
      <div className="toolbar__start">
        <div className="toolbar__identity">
          <span className="toolbar__title kf-title">{title}</span>
          <span className="toolbar__save">Prototype – ingenting lagres</span>
        </div>
      </div>
      <button type="button" className="btn btn--ghost btn--icon" aria-label="Angre" title="Angre (Ctrl+Z)" disabled={!canUndo} data-testid="undo" onClick={undo}>
        <Icon name="undo" />
      </button>
      <button type="button" className="btn btn--ghost btn--icon" aria-label="Gjør om" title="Gjør om (Ctrl+Shift+Z)" disabled={!canRedo} data-testid="redo" onClick={redo}>
        <Icon name="redo" />
      </button>
      <Choice label="Kort med tittel" value={theme.titledCardStyle} options={CARD_STYLES} testId="card-style" onChange={(titledCardStyle) => setTheme({ titledCardStyle })} />
      <Choice label="Slidetittel" value={theme.slideTitleStyle} options={TITLE_STYLES} testId="title-style" onChange={(slideTitleStyle) => setTheme({ slideTitleStyle })} />
      <div className="toolbar__spacer" />
      <button type="button" className="btn btn--ghost" data-testid="open-guide" onClick={() => set({ guide: true })}>
        <Icon name="info" size={15} /> Hva kan jeg prøve?
      </button>
      <button type="button" className="btn btn--ghost" title="Begynn på nytt med prøvepresentasjonen" onClick={reset}>
        <Icon name="reset" size={15} /> Start på nytt
      </button>
      <button type="button" className="btn btn--primary" data-testid="present-open" onClick={() => set({ presenting: true })}>
        <Icon name="play" size={15} /> Vis
      </button>
    </header>
  )
}

function Choice<T extends string>({ label, value, options, onChange, testId }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void; testId: string }) {
  return (
    <label className="kf-choice">
      <span>{label}</span>
      <select className="select" value={value} data-testid={testId} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

const NEXT = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'])
const PREVIOUS = new Set(['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'])

function useKeys(player: React.RefObject<Playback | null>): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const state = usePrototype.getState()
      const target = event.target instanceof HTMLElement ? event.target : null
      if (state.presenting || state.guide || event.defaultPrevented || useContextMenu.getState().menu) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        if (target?.closest('input:not([type="range"])')) return
        event.preventDefault()
        if (event.shiftKey) state.redo()
        else state.undo()
        return
      }
      if (target?.closest('input, select, textarea') || event.ctrlKey || event.metaKey || event.altKey) return
      if (state.preview) {
        if (event.key === 'Escape') stopHere()
        else if (isPressOnOwner(event)) return
        else if (NEXT.has(event.key)) player.current?.next()
        else if (PREVIOUS.has(event.key)) player.current?.previous()
        else return
        event.preventDefault()
        return
      }
      if (event.key === 'Escape') leaveLevel()
      else if (event.key === 'ArrowDown') step(1)
      else if (event.key === 'ArrowUp') step(-1)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [player])
}

/** Ett nivå ut: fra teksten til panelet, til kortet, til gruppen, og til slutt ingenting. */
function leaveLevel(): void {
  const state = usePrototype.getState()
  const parent = state.selection.length === 1 ? elementsOf(slideOf(state)).get(state.selection[0])?.parent : null
  state.select(parent ? [parent] : [])
}

/** Gjennom nøkkelbildene, og videre til nabosliden når de tar slutt. */
function step(by: 1 | -1): void {
  const state = usePrototype.getState()
  const { slides } = state.doc.deck
  const count = framesOf(state).length
  const next = state.index + by
  if (count > 0 && next >= 0 && next < count) {
    state.selectKeyframe(next)
    return
  }
  const slide = slides[slides.findIndex((candidate) => candidate.id === state.slideId) + by]
  if (!slide) return
  const frames = state.doc.keyframes[slide.id]?.length ?? 0
  state.selectSlide(slide.id, by < 0 ? Math.max(0, frames - 1) : 0)
}
