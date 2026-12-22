/**
 * Bunnflaten (§ 15.6 A, § 24.1 I, § 24.2 J): temaet og sidens nøkkelbilder
 * eller presentasjonstrinn redigeres i én ikke-modal flate nederst i editoren,
 * under gjeldende slide, i stedet for i en dialog over den. Et valg i flatens
 * hode bytter mellom dem; høyde, sammenfolding og kikk er felles. Resten av
 * denne kommentaren gjelder temaet; de andre står i `../keyframes/` og
 * `../steps/`.
 *
 * - Gjeldende slide krymper proporsjonalt til plassen som er igjen og viser
 *   hver endring straks. Alt går gjennom de vanlige kommandoene, så fit,
 *   fontinnlasting og angre virker som ellers, også etter at flaten er lukket.
 * - Personen kan bla mellom slides med flaten åpen; den er ikke en dialog og
 *   stenger ikke resten av editoren.
 * - Seks faner. Flaten vet ikke hva de inneholder (`tabs/`), bare hvor de står.
 * - Høyden dras i den øvre kanten (eller med piltastene på den), og flaten kan
 *   foldes sammen til bare fanerekken – sammenfolding er ikke lukking.
 * - «Vis opprinnelig» viser temaet fra da flaten ble åpnet, som et utkast på
 *   lerretet, uten å endre dokumentet eller historikken.
 * - Eksempelskjermen stikker opp til venstre over flaten og kan skjules.
 *
 * Fane, høyde og eksempel står i `themeWorkspaceStore`, så de overlever at
 * flaten tegnes i det andre skallet. Det samme gjør en malendring som pågår
 * (`ThemeWorkspaceScope`).
 */

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react'
import { applyThemeTemplate } from '../../../domain/commands'
import { HUMAN_EDIT } from '../../../domain/commands/manualLayout'
import { themeTemplateContent } from '../../../domain/themeTemplate'
import { useEditorStore, useShownPresentation } from '../../../state/store'
import { notify } from '../../../state/toast'
import { useScrollEdges } from '../../components/scrollEdges'
import { Icon } from '../../components/Icon'
import { ThemeExample } from './ThemeExample'
import { sameValue } from './themeChange'
import { THEME_TAB_DEFINITIONS, type ThemeTabId } from './themeTabs'
import { RESTORED_WITHOUT_LOGO, restorableTheme, restoreTheme } from '../themeTemplates'
import { ThemeShellProvider, useThemeEdit } from './themeWorkspaceContext'
import {
  bottomSurfaces,
  clampWorkspaceHeight,
  useThemeWorkspace,
  type BottomSurface,
  type ThemeShell,
} from './themeWorkspaceStore'
import { THEME_TAB_CONTENT } from './tabs'
import { KeyframesWorkspace, KeyframesWorkspaceTools } from '../keyframes/KeyframesWorkspace'
import { StepsWorkspace, StepsWorkspaceTools } from '../steps/StepsWorkspace'

/** Omtrent hvor høy en sammenfoldet flate er (bare fanerekken), før den er målt. */
const COLLAPSED_HEIGHT = 44

/**
 * Hvor lenge pekeren kan være ute av en flate den har foldet ut, før den foldes
 * sammen igjen: nok til at en pekebevegelse som snubler over kanten, ikke
 * lukker den, og kort nok til at den føles som å følge pekeren.
 */
const UNPEEK_DELAY_MS = 250

/** Ett trykk på en piltast på høydehåndtaket. */
const RESIZE_STEP = 24

export function ThemeWorkspace({
  shell,
  derivedPage = false,
}: {
  shell: ThemeShell
  /** Scenen viser en avledet side: presentasjonstrinnene sier at den ikke har noen. */
  derivedPage?: boolean
}) {
  const presentation = useEditorStore((state) => state.presentation)
  const shown = useShownPresentation()
  const preview = useEditorStore((state) => state.preview)
  const showPreview = useEditorStore((state) => state.showPreview)
  const assetReplacements = useEditorStore((state) => state.assetReplacements)
  const workspace = useThemeWorkspace()
  const edit = useThemeEdit()
  const panelRef = useRef<HTMLElement>(null)
  const headRef = useRef<HTMLElement>(null)
  const room = useRoom(panelRef, workspace.open)
  const collapsedHeight = useCollapsedHeight(panelRef, headRef, workspace.open)
  const hover = useHoverPeek(workspace.peek, workspace.unpeek, shell === 'desktop')
  const baseId = useId()

  const origin = workspace.origin
  /*
   * «Vis opprinnelig» gjelder bare så lenge dokumentet står slik det stod da
   * knappen ble trykket: utkastet er regnet fra det (`preview.base`), og en
   * hvilken som helst endring gjør det foreldet. Da er knappen ikke lenger inne.
   */
  const showingOrigin = workspace.showingOrigin && preview !== null && preview.base === presentation
  // Sammenlignet med det som faktisk kan settes tilbake: en logo som er byttet
  // ut, står der den står nå, og en som er slettet for godt, er ikke med.
  const restorable = origin && presentation ? restorableTheme(origin, presentation, assetReplacements) : null
  const unchanged =
    !restorable ||
    !presentation ||
    sameValue(themeTemplateContent(presentation), { content: restorable.content, logoAssetId: restorable.logoAssetId })

  if (!presentation || !shown || !workspace.open) return null

  const height = clampWorkspaceHeight(workspace.height[shell], room)
  const surface = workspace.surface
  const { label, show } = bottomSurfaces().find(({ id }) => id === surface) ?? bottomSurfaces()[0]
  const exampleVisible = surface === 'theme' && workspace.example[shell]
  const TabContent = THEME_TAB_CONTENT[workspace.tab]
  // En flate som pekeren har foldet ut, legger seg over sliden i stedet for å
  // ta plass fra den: sliden står stille mens pekeren går forbi.
  const peeking = workspace.peeking
  const drawnHeight = workspace.collapsed ? collapsedHeight : height
  // Det man ser: fast utfoldet, eller foldet ut av pekeren.
  const unfolded = !workspace.collapsed && !peeking

  const toggleOrigin = (): void => {
    if (showingOrigin) {
      showPreview(null)
      workspace.setShowingOrigin(false)
      return
    }
    if (!origin) return
    showPreview((current) => {
      const usable = restorableTheme(origin, current, assetReplacements)
      return applyThemeTemplate(current, usable.content, usable.logoAssetId, HUMAN_EDIT)
    })
    if (useEditorStore.getState().preview === null) {
      notify.error('Det opprinnelige temaet kan ikke vises lenger.')
      return
    }
    workspace.setShowingOrigin(true)
  }

  /** Sett temaet tilbake slik det var da presentasjonen ble åpnet, som ett angrebart steg. */
  const restoreOrigin = (): void => {
    if (!origin) return
    if (showingOrigin) {
      showPreview(null)
      workspace.setShowingOrigin(false)
    }
    const outcome = restoreTheme(origin)
    if (outcome === 'restored') notify.success('Temaet er satt tilbake slik det var da presentasjonen ble åpnet.')
    else if (outcome === 'restored-without-logo') notify.info(RESTORED_WITHOUT_LOGO)
    else notify.error('Temaet kunne ikke settes tilbake.')
  }

  const toggleFolded = (): void => {
    if (unfolded) workspace.collapse()
    else workspace.expand()
  }

  const resizeTo = (next: number): void => {
    workspace.setHeight(shell, clampWorkspaceHeight(next, room))
    if (!unfolded) workspace.expand()
  }

  const onResizePointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const startY = event.clientY
    const startHeight = workspace.collapsed ? 0 : height
    const move = (moveEvent: globalThis.PointerEvent): void => {
      resizeTo(startHeight + (startY - moveEvent.clientY))
    }
    const end = (): void => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', end)
      handle.removeEventListener('pointercancel', end)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
  }

  const onResizeKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const steps: Record<string, number> = { ArrowUp: RESIZE_STEP, ArrowDown: -RESIZE_STEP, PageUp: RESIZE_STEP * 4, PageDown: -RESIZE_STEP * 4 }
    if (event.key in steps) {
      event.preventDefault()
      resizeTo(height + steps[event.key])
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      resizeTo(event.key === 'End' ? Number.POSITIVE_INFINITY : 0)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      toggleFolded()
    }
  }

  return (
    <ThemeShellProvider shell={shell}>
      <section
        ref={panelRef}
        className="theme-workspace"
        data-testid="theme-workspace"
        data-shell={shell}
        data-collapsed={workspace.collapsed ? '' : undefined}
        data-peeking={peeking ? '' : undefined}
        data-surface={surface}
        data-theme-workspace=""
        aria-label={label}
        style={
          {
            height: drawnHeight,
            // Utfoldet av pekeren tar flaten ikke plass fra sliden: den legger seg over.
            marginTop: peeking ? collapsedHeight - drawnHeight : 0,
            // Plassen sliden over har igjen; eksempelskjermen krymper etter den i lave vinduer.
            '--theme-stage-room': `${Math.max(0, room - (unfolded ? height : collapsedHeight))}px`,
          } as CSSProperties
        }
        {...(shell === 'desktop' ? hover : {})}
      >
        {exampleVisible && <ThemeExample shown={shown} onHide={() => workspace.setExample(shell, false)} />}

        <div
          className="theme-workspace__resize"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Temaflatens høyde"
          aria-valuemin={0}
          aria-valuemax={clampWorkspaceHeight(Number.POSITIVE_INFINITY, room)}
          aria-valuenow={workspace.collapsed ? 0 : height}
          tabIndex={0}
          data-testid="theme-workspace-resize"
          onPointerDown={onResizePointerDown}
          onKeyDown={onResizeKey}
          onDoubleClick={toggleFolded}
        />

        <header className="theme-workspace__head" ref={headRef}>
          {/* Hva flaten viser. På kompakt flate står temafanene på en egen rad under. */}
          <SurfaceSwitch active={surface} onSelect={workspace.setSurface} />
          {surface === 'theme' && <ThemeTabList baseId={baseId} active={workspace.tab} onSelect={workspace.setTab} />}

          <div className="theme-workspace__tools">
            {surface === 'steps' ? (
              <StepsWorkspaceTools derivedPage={derivedPage} />
            ) : surface === 'keyframes' ? (
              <KeyframesWorkspaceTools derivedPage={derivedPage} />
            ) : edit.editing ? (
              <>
                <button
                  type="button"
                  className="btn btn--sm"
                  data-testid="theme-template-edit-cancel"
                  disabled={edit.pending || edit.busy}
                  onClick={() => void edit.cancel()}
                >
                  Avbryt
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--primary"
                  data-testid="theme-template-edit-save"
                  disabled={edit.pending || edit.busy || !edit.editing.name.trim()}
                  onClick={() => void edit.save()}
                >
                  {edit.pending ? 'Lagrer …' : 'Lagre i malen'}
                </button>
              </>
            ) : (
              <button
                type="button"
                className={showingOrigin ? 'btn btn--sm btn--active theme-workspace__tool' : 'btn btn--sm theme-workspace__tool'}
                aria-pressed={showingOrigin}
                disabled={unchanged && !showingOrigin}
                title={
                  unchanged && !showingOrigin
                    ? 'Temaet er ikke endret siden presentasjonen ble åpnet'
                    : 'Vis temaet slik det var da presentasjonen ble åpnet, uten å endre noe'
                }
                data-testid="theme-show-origin"
                onClick={toggleOrigin}
              >
                <Icon name="compare" size={14} />
                <span className="theme-workspace__tool-label">Opprinnelig</span>
              </button>
            )}
            {surface === 'theme' && !edit.editing && (
              <button
                type="button"
                className="btn btn--sm theme-workspace__tool"
                disabled={unchanged}
                title={
                  unchanged
                    ? 'Temaet er ikke endret siden presentasjonen ble åpnet'
                    : 'Sett temaet tilbake slik det var da presentasjonen ble åpnet. Kan angres.'
                }
                data-testid="theme-restore-origin"
                onClick={restoreOrigin}
              >
                <Icon name="reset" size={14} />
                <span className="theme-workspace__tool-label">Gjenopprett</span>
              </button>
            )}
            {surface === 'theme' && (
            <button
              type="button"
              className={exampleVisible ? 'btn btn--sm btn--active theme-workspace__tool' : 'btn btn--sm theme-workspace__tool'}
              aria-pressed={exampleVisible}
              title={exampleVisible ? 'Skjul eksempelsliden' : 'Vis eksempelsliden'}
              data-testid="theme-example-toggle"
              onClick={() => workspace.setExample(shell, !exampleVisible)}
            >
              <Icon name="slide" size={14} />
              <span className="theme-workspace__tool-label">Eksempel</span>
            </button>
            )}
            {shell === 'desktop' && (
              <button
                type="button"
                className={
                  workspace.hoverOpens ? 'btn btn--ghost btn--icon btn--sm btn--active' : 'btn btn--ghost btn--icon btn--sm'
                }
                aria-pressed={workspace.hoverOpens}
                aria-label="Fold ut når pekeren er over"
                title={
                  workspace.hoverOpens
                    ? 'Temaflaten folder seg ut når pekeren er over den. Trykk for å åpne og lukke den bare selv.'
                    : 'Temaflaten åpnes og lukkes bare med knappen. Trykk for at den skal folde seg ut når pekeren er over den.'
                }
                data-testid="theme-hover-toggle"
                onClick={() => workspace.setHoverOpens(!workspace.hoverOpens)}
              >
                <Icon name="target" size={16} />
              </button>
            )}
            <button
              type="button"
              className="btn btn--ghost btn--icon btn--sm"
              aria-expanded={unfolded}
              aria-controls={`${baseId}-panel`}
              aria-label={unfolded ? 'Fold sammen flaten' : show}
              title={unfolded ? 'Fold sammen' : peeking ? 'La flaten stå åpen' : show}
              data-testid="theme-workspace-collapse"
              onClick={toggleFolded}
            >
              <Icon name={unfolded ? 'chevron-down' : 'chevron-up'} size={16} />
            </button>
          </div>
        </header>

        {surface === 'theme' ? (
          <div
            className="theme-workspace__body"
            role="tabpanel"
            id={`${baseId}-panel`}
            aria-labelledby={`${baseId}-tab-${workspace.tab}`}
            inert={workspace.collapsed || undefined}
            aria-hidden={workspace.collapsed || undefined}
            data-testid={`theme-tab-${workspace.tab}`}
          >
            <div className="theme-workspace__groups">
              <TabContent presentation={presentation} shown={shown} />
            </div>
          </div>
        ) : (
          <div
            className="theme-workspace__body"
            id={`${baseId}-panel`}
            inert={workspace.collapsed || undefined}
            aria-hidden={workspace.collapsed || undefined}
          >
            {surface === 'keyframes' ? (
              <KeyframesWorkspace derivedPage={derivedPage} />
            ) : (
              <StepsWorkspace presentation={presentation} derivedPage={derivedPage} />
            )}
          </div>
        )}

      </section>
    </ThemeShellProvider>
  )
}

/**
 * Valget mellom det flaten kan vise: knapper side om side, den
 * som vises er trykket inn. Et trykk folder flaten ut på det valgte, også når
 * det allerede var valgt – som et trykk på en fane.
 */
function SurfaceSwitch({ active, onSelect }: { active: BottomSurface; onSelect: (surface: BottomSurface) => void }) {
  return (
    <div className="bottom-switch" role="group" aria-label="Hva flaten viser">
      {bottomSurfaces().map((surface) => (
        <button
          key={surface.id}
          type="button"
          className="bottom-switch__option"
          aria-pressed={surface.id === active}
          aria-label={surface.label}
          title={surface.label}
          data-testid={`bottom-surface-${surface.id}`}
          onClick={() => onSelect(surface.id)}
        >
          <Icon name={surface.icon} size={15} />
          <span>{surface.label}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * Fanerekken: én fane er valgt, piltastene flytter mellom dem og Home/End går
 * til ytterpunktene, som i enhver fanerekke. Rekken ruller vannrett når den ikke
 * får plass, så ingen fane blir borte.
 */
function ThemeTabList({
  baseId,
  active,
  onSelect,
}: {
  baseId: string
  active: ThemeTabId
  onSelect: (tab: ThemeTabId) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  // En rekke som ruller sidelengs, viser at den gjør det: kanten med mer bak seg tones ut.
  const markEdges = useScrollEdges<HTMLDivElement>()

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const index = THEME_TAB_DEFINITIONS.findIndex((tab) => tab.id === active)
    const last = THEME_TAB_DEFINITIONS.length - 1
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % (last + 1)
        : event.key === 'ArrowLeft'
          ? (index + last) % (last + 1)
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null
    if (next === null) return
    event.preventDefault()
    const tab = THEME_TAB_DEFINITIONS[next].id
    onSelect(tab)
    listRef.current?.querySelector<HTMLElement>(`[data-tab="${tab}"]`)?.focus()
  }

  // Den valgte fanen rulles fram, også når den ble valgt i en annen økt.
  useLayoutEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-tab="${active}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [active])

  return (
    <div
      className="theme-tabs"
      role="tablist"
      aria-label="Temavalg"
      ref={(element) => {
        listRef.current = element
        markEdges(element)
      }}
      onKeyDown={onKeyDown}
    >
      {THEME_TAB_DEFINITIONS.map((tab) => {
        const selected = tab.id === active
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${baseId}-tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`${baseId}-panel`}
            tabIndex={selected ? 0 : -1}
            className="theme-tabs__tab"
            data-tab={tab.id}
            data-testid={`theme-tab-button-${tab.id}`}
            onClick={() => onSelect(tab.id)}
          >
            <Icon name={tab.icon} size={15} />
            <span>{tab.label}</span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * Høyden flaten og sliden over den deler: fra toppen av editorens kropp til
 * bunnen av flaten. Målt, fordi verktøylinjer, tekstverktøylinje og
 * skjermtastatur tar ulik plass, og regnet på nytt når vinduet endres.
 */
function useRoom(panelRef: RefObject<HTMLElement | null>, open: boolean): number {
  const [room, setRoom] = useState(() => (typeof window === 'undefined' ? 800 : window.innerHeight))
  useLayoutEffect(() => {
    const panel = panelRef.current
    const editor = panel?.closest<HTMLElement>('.editor')
    const body = editor?.querySelector<HTMLElement>('.editor__body')
    if (!panel || !editor || !body) return
    const measure = (): void => {
      const next = Math.max(0, Math.round(panel.getBoundingClientRect().bottom - body.getBoundingClientRect().top))
      setRoom((current) => (current === next ? current : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(editor)
    observer.observe(body)
    window.visualViewport?.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.visualViewport?.removeEventListener('resize', measure)
    }
  }, [panelRef, open])
  return room
}

/**
 * Høyden av en sammenfoldet flate: fanerekken, målt, siden den er høyere på
 * kompakt flate (to rader) enn på stor skjerm, pluss flatens egen kantlinje
 * øverst. Flaten tegnes med denne høyden når den er sammenfoldet, så folding
 * kan gli i stedet for å hoppe.
 *
 * Rekkens skillelinje mot innholdet regnes ikke med: den finnes bare utfoldet,
 * og målt med den ville høyden avhenge av om rekken sist ble målt utfoldet
 * eller sammenfoldet, og flaten hoppe en piksel når den måles på nytt.
 */
function useCollapsedHeight(
  panelRef: RefObject<HTMLElement | null>,
  headRef: RefObject<HTMLElement | null>,
  open: boolean,
): number {
  const [measured, setMeasured] = useState(COLLAPSED_HEIGHT)
  useLayoutEffect(() => {
    const panel = panelRef.current
    const head = headRef.current
    if (!panel || !head) return
    const measure = (): void => {
      // En skjult flate (mens et felt skrives i på telefon) har ingen høyde å måle.
      if (head.clientHeight === 0) return
      const next = Math.ceil(head.clientHeight + panel.clientTop)
      setMeasured((current) => (current === next ? current : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(head)
    return () => observer.disconnect()
  }, [panelRef, headRef, open])
  return measured
}

/**
 * Pekeren over flaten folder den ut (`peek`), og når den går ut, foldes den
 * sammen igjen litt etter (`unpeek`). Bare en mus: en finger har ingen «over».
 * React regner inn og ut etter komponenttreet, så en meny eller fargevelger som
 * er åpnet fra flaten og tegnet utenfor den, holder den fortsatt oppe.
 *
 * Et kikk hører til pekeren som holder det oppe. Forsvinner muligheten for det
 * – skallet byttes til kompakt (`enabled` usann) eller flaten tas bort – folder
 * et kikk seg sammen med en gang, så det aldri blir stående over sliden uten
 * noe som avslutter det. En fast utfoldet flate er ikke et kikk og står.
 */
function useHoverPeek(peek: () => void, unpeek: () => void, enabled: boolean) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stop = (): void => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => {
    const end = (): void => {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
      unpeek()
    }
    if (!enabled) end()
    return end
  }, [enabled, unpeek])
  return {
    onPointerEnter: (event: PointerEvent<HTMLElement>): void => {
      if (event.pointerType !== 'mouse') return
      stop()
      peek()
    },
    onPointerLeave: (event: PointerEvent<HTMLElement>): void => {
      if (event.pointerType !== 'mouse') return
      stop()
      timer.current = setTimeout(() => {
        timer.current = null
        unpeek()
      }, UNPEEK_DELAY_MS)
    },
  }
}
