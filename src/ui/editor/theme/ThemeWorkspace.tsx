/**
 * Temaarbeidsflaten (§ 15.6 A): temaet redigeres i en ikke-modal flate nederst
 * i editoren, under gjeldende slide, i stedet for i en dialog over den.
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
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { useScrollEdges } from '../../components/scrollEdges'
import { Icon } from '../../components/Icon'
import { ThemeExample } from './ThemeExample'
import { sameValue } from './themeChange'
import { THEME_TAB_DEFINITIONS, type ThemeTabId } from './themeTabs'
import { ThemeShellProvider, useThemeEdit } from './themeWorkspaceContext'
import { clampWorkspaceHeight, useThemeWorkspace, type ThemeShell } from './themeWorkspaceStore'
import { THEME_TAB_CONTENT } from './tabs'

/** Omtrent hvor høy en sammenfoldet flate er: bare fanerekken. */
const COLLAPSED_HEIGHT = 44

/** Ett trykk på en piltast på høydehåndtaket. */
const RESIZE_STEP = 24

export function ThemeWorkspace({ shell }: { shell: ThemeShell }) {
  const presentation = useEditorStore((state) => state.presentation)
  const shown = useShownPresentation()
  const preview = useEditorStore((state) => state.preview)
  const showPreview = useEditorStore((state) => state.showPreview)
  const workspace = useThemeWorkspace()
  const edit = useThemeEdit()
  const [closing, setClosing] = useState(false)
  const panelRef = useRef<HTMLElement>(null)
  const room = useRoom(panelRef, workspace.open)
  const baseId = useId()

  const origin = workspace.origin
  /*
   * «Vis opprinnelig» gjelder bare så lenge dokumentet står slik det stod da
   * knappen ble trykket: utkastet er regnet fra det (`preview.base`), og en
   * hvilken som helst endring gjør det foreldet. Da er knappen ikke lenger inne.
   */
  const showingOrigin = workspace.showingOrigin && preview !== null && preview.base === presentation
  const unchanged =
    !origin || !presentation || sameValue(themeTemplateContent(presentation), { content: origin.content, logoAssetId: origin.logoAssetId })

  // Et utkast av opprinnelig tema skal ikke bli stående etter at flaten er lukket.
  useEffect(
    () => () => {
      if (useThemeWorkspace.getState().showingOrigin) {
        useEditorStore.getState().showPreview(null)
        useThemeWorkspace.getState().setShowingOrigin(false)
      }
    },
    [],
  )

  if (!presentation || !shown || !workspace.open) return null

  const height = clampWorkspaceHeight(workspace.height[shell], room)
  const exampleVisible = workspace.example[shell]
  const TabContent = THEME_TAB_CONTENT[workspace.tab]

  const toggleOrigin = (): void => {
    if (showingOrigin) {
      showPreview(null)
      workspace.setShowingOrigin(false)
      return
    }
    if (!origin) return
    showPreview((current) => applyThemeTemplate(current, origin.content, origin.logoAssetId, HUMAN_EDIT))
    if (useEditorStore.getState().preview === null) {
      notify.error('Det opprinnelige temaet kan ikke vises lenger.')
      return
    }
    workspace.setShowingOrigin(true)
  }

  /** Lukking spør først mens en mal endres: ellers ville endringene stå i presentasjonen og ikke i malen. */
  const requestClose = (): void => {
    if (edit.editing) setClosing(true)
    else workspace.close()
  }

  const finishEditing = async (keep: boolean): Promise<void> => {
    setClosing(false)
    if (!(keep ? await edit.save() : edit.cancel())) return
    workspace.close()
  }

  const resizeTo = (next: number): void => {
    workspace.setHeight(shell, clampWorkspaceHeight(next, room))
    if (workspace.collapsed) workspace.setCollapsed(false)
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
      workspace.setCollapsed(!workspace.collapsed)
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
        data-theme-workspace=""
        aria-label="Tema"
        style={
          {
            ...(workspace.collapsed ? {} : { height }),
            // Plassen sliden over har igjen; eksempelskjermen krymper etter den i lave vinduer.
            '--theme-stage-room': `${Math.max(0, room - (workspace.collapsed ? COLLAPSED_HEIGHT : height))}px`,
          } as CSSProperties
        }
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
          onDoubleClick={() => workspace.setCollapsed(!workspace.collapsed)}
        />

        <header className="theme-workspace__head">
          {/* På kompakt flate står fanene på en egen rad, og raden over sier hva flaten er. */}
          {shell === 'compact' && <h2 className="theme-workspace__title">Tema</h2>}
          <ThemeTabList baseId={baseId} active={workspace.tab} onSelect={workspace.setTab} />

          <div className="theme-workspace__tools">
            {edit.editing ? (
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
                    ? 'Temaet er ikke endret siden temaflaten ble åpnet'
                    : 'Vis temaet slik det var da temaflaten ble åpnet, uten å endre noe'
                }
                data-testid="theme-show-origin"
                onClick={toggleOrigin}
              >
                <Icon name="compare" size={14} />
                <span className="theme-workspace__tool-label">Opprinnelig</span>
              </button>
            )}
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
            <button
              type="button"
              className="btn btn--ghost btn--icon btn--sm"
              aria-expanded={!workspace.collapsed}
              aria-controls={`${baseId}-panel`}
              aria-label={workspace.collapsed ? 'Vis temavalgene' : 'Fold sammen temaflaten'}
              title={workspace.collapsed ? 'Vis temavalgene' : 'Fold sammen'}
              data-testid="theme-workspace-collapse"
              onClick={() => workspace.setCollapsed(!workspace.collapsed)}
            >
              <Icon name={workspace.collapsed ? 'chevron-up' : 'chevron-down'} size={16} />
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--icon btn--sm"
              aria-label="Lukk tema"
              title="Lukk tema – endringene beholdes"
              data-testid="theme-done"
              onClick={requestClose}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        </header>

        <div
          className="theme-workspace__body"
          role="tabpanel"
          id={`${baseId}-panel`}
          aria-labelledby={`${baseId}-tab-${workspace.tab}`}
          hidden={workspace.collapsed}
          data-testid={`theme-tab-${workspace.tab}`}
        >
          <div className="theme-workspace__groups">
            <TabContent presentation={presentation} shown={shown} />
          </div>
        </div>

        <ConfirmDialog
          open={closing}
          title="Lagre endringene i malen?"
          message={
            edit.editing
              ? `Du har endret malen «${edit.editing.template.name}». «Ikke lagre» setter presentasjonen tilbake slik den var.`
              : ''
          }
          confirmLabel="Lagre i malen"
          confirmTone="primary"
          alternativeLabel="Ikke lagre"
          cancelLabel="Fortsett å endre"
          onConfirm={() => void finishEditing(true)}
          onAlternative={() => void finishEditing(false)}
          onCancel={() => setClosing(false)}
        />
      </section>
    </ThemeShellProvider>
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
