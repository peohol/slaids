/**
 * Mesh-editoren (IMPLEMENTATION_PLAN.md § 14.2, etappe 2 og 3): prototypens
 * funksjoner i Slaids' utseende, for hvert fyllfelt som kan ha en gradient –
 * også animasjonen, som spilles av i editoren (`MeshAnimationPanel`).
 *
 * Som gradienteditoren (§ 14.1) er den kontrollert: eieren gir fyllet
 * (`value`) og får hver ferdige endring tilbake (`onChange`) – ett kall per
 * drag, per glidebryter som slippes, per felt og per knapp –, så hvert kall
 * kan bli ett angresteg. Utkastet under et drag tegnes live i editoren; sliden
 * får det først når draget slippes, så hvert mellomtrinn ikke blir et nytt
 * stillbilde i hurtiglageret.
 *
 * Arbeidsflaten og visningsvalgene står i dialogens faste felt
 * (`DialogPreview`), så de blir stående mens innstillingene rulles.
 *
 * Hva hver handling gjør med fyllet, står i `domain/meshEdit.ts`.
 */

import { useMemo, useState } from 'react'
import { visibleSurfaceRegion } from '../../../domain/gradient'
import type { ColorInterpolation } from '../../../domain/mesh'
import { GRID_LIMITS, randomSeed } from '../../../domain/mesh'
import { meshFrameAt, type MeshFill } from '../../../domain/meshFill'
import {
  animateMesh,
  freezeMesh,
  hasManualHandles,
  meshGridLimits,
  resetMeshGeometry,
  resetMeshHandles,
  resizeMesh,
  setMeshAspectRatio,
  setMeshAnimation,
  setMeshInterpolation,
  setMeshNodeColor,
} from '../../../domain/meshEdit'
import { notify } from '../../../state/toast'
import type { MeshOverlayView } from '../../mesh/MeshOverlay'
import { Icon } from '../Icon'
import { GRIP_MARGIN } from '../../mesh/handleGrip'
import { DialogPreview, useDialogPreviewHeight, useMeasuredHeight } from '../Modal'
import { AspectField } from '../gradient/AspectField'
import { useGradientDrag } from '../gradient/useGradientDrag'
import { MeshAnimationPanel } from './MeshAnimationPanel'
import { MeshColorFields } from './MeshColorFields'
import { MeshNodeRules } from './MeshNodeRules'
import { MeshResultPreview } from './MeshResultPreview'
import { MeshSurface } from './MeshSurface'
import { useEditorPlayback } from './useEditorPlayback'

export interface MeshEditorProps {
  value: MeshFill
  /** Én ferdig endring. */
  onChange: (fill: MeshFill) => void
  /** Bredde/høyde for det som fylles. */
  objectAspect?: number
  /** Hva som fylles, for skjermlesere. */
  objectLabel?: string
  /** Endres når verdien er i ferd med å endres utenfra (angre, gjør om): et drag slippes. */
  interruptions?: number
}

/** Hvor høy flaten blir i dialogen. */
const SURFACE_MAX_HEIGHT = 420
/** Hvor høy forhåndsvisningen av fyllet blir, når arbeidsflaten er strukket. */
const RESULT_MAX_HEIGHT = 160
/**
 * Proporsjonene arbeidsflaten holdes innenfor. Gradienten og objektet kan
 * være langt mer avlange (0,01–100), men da ville et tett rutenett hatt under
 * en piksel mellom punktene; arbeidsflaten strekkes i stedet, og fyllet slik
 * det blir, vises for seg (`MeshResultPreview`).
 */
const EDIT_ASPECT = { min: 1 / 3, max: 3 }
/**
 * Kortere enn dette blir arbeidsflatens korteste side ikke, så punktene i et
 * tett rutenett kan treffes med en finger. Får den ikke plass slik i dialogens
 * faste felt, står fyllet der i stedet, helt og nedskalert, og arbeidsflaten
 * står i det som rulles (§ 44.6).
 */
const MIN_SIDE = 100

const VIEW_LABELS: Record<keyof MeshOverlayView, string> = { grid: 'Linjer', nodes: 'Punkter', handles: 'Håndtak' }
const BLEND_LABELS: Record<ColorInterpolation, string> = { smooth: 'Myk', linear: 'Lineær' }

export function MeshEditor({
  value,
  onChange,
  objectAspect = 16 / 9,
  objectLabel = 'Fyllet',
  interruptions,
}: MeshEditorProps) {
  const { shown, begin, commit, startAdjust, adjust, release, cancelAdjust } = useGradientDrag(
    value,
    onChange,
    undefined,
    interruptions,
  )
  const [view, setView] = useState<MeshOverlayView>({ grid: true, nodes: true, handles: true })
  // Visningsknappene står under arbeidsflaten og tar plass i det samme feltet.
  const [viewToggles, setViewToggles] = useState<HTMLDivElement | null>(null)
  const togglesHeight = useMeasuredHeight(viewToggles)
  const besideSurface =
    viewToggles?.parentElement && togglesHeight > 0
      ? togglesHeight + (parseFloat(getComputedStyle(viewToggles.parentElement).rowGap) || 0)
      : 0
  // Høyden dialogens faste felt gir et bilde; `undefined` utenfor en dialog.
  const room = useDialogPreviewHeight()
  const [selection, setSelection] = useState<number | null>(0)
  const { rows, cols } = shown.mesh
  const count = rows * cols
  // Et valg som ikke finnes lenger (rutenettet er mindre), blir det siste som gjør det.
  const selected = selection === null ? null : Math.min(selection, count - 1)
  const limits = meshGridLimits(shown)
  const visible = visibleSurfaceRegion(shown.aspectRatio, objectAspect)
  const cropped = visible.width < 1 || visible.height < 1
  const surfaceAspect = shown.aspectRatio ?? objectAspect
  const editAspect = Math.min(EDIT_ASPECT.max, Math.max(EDIT_ASPECT.min, surfaceAspect))
  const stretched = editAspect !== surfaceAspect
  // Arbeidsflaten i det faste feltet: så høy som feltet gir plass til, med
  // gripekanten og knappene. Blir den korteste siden da for kort til
  // fingeren (en høy flate, eller et lavt felt på en telefon på siden), står
  // flaten i det som rulles, og feltet viser fyllet slik det blir.
  const fixedHeight = room === undefined ? SURFACE_MAX_HEIGHT : Math.min(SURFACE_MAX_HEIGHT, room - 2 * GRIP_MARGIN - besideSurface)
  const surfaceFixed = room === undefined || fixedHeight * Math.min(editAspect, 1) >= MIN_SIDE
  const playback = useEditorPlayback(shown.animation)
  const { clock } = playback
  const frame = useMemo(() => meshFrameAt(shown, clock), [shown, clock])

  const resize = (nextRows: number, nextCols: number) => {
    const { fill, dropped } = resizeMesh(value, nextRows, nextCols)
    commit(fill)
    if (dropped > 0)
      notify.info(
        dropped === 1
          ? 'Ett punkt med egne fargeregler finnes ikke lenger, så regelen er fjernet.'
          : `${dropped} punkter med egne fargeregler finnes ikke lenger, så reglene er fjernet.`,
      )
  }

  /** Arbeidsflaten med visningsknappene under, `maxHeight` høy. */
  const stage = (maxHeight: number) => (
    <div className="mesh-editor__stage">
      <MeshSurface
        shown={shown}
        frame={frame}
        value={value}
        aspect={editAspect}
        maxHeight={maxHeight}
        visible={visible}
        view={view}
        selected={view.nodes ? selected : null}
        onSelect={setSelection}
        onDrag={begin}
        onCommit={commit}
        label={`${objectLabel} med mesh-gradienten`}
      />
      <div className="segmented mesh-editor__view" role="group" aria-label="Vis" ref={setViewToggles}>
        {(Object.keys(VIEW_LABELS) as (keyof MeshOverlayView)[]).map((key) => (
          <button
            key={key}
            type="button"
            className="btn btn--sm"
            aria-pressed={view[key]}
            onClick={() => setView((before) => ({ ...before, [key]: !before[key] }))}
            data-testid={`mesh-view-${key}`}
          >
            {VIEW_LABELS[key]}
          </button>
        ))}
      </div>
    </div>
  )

  return (
    <div className="mesh-editor" data-testid="mesh-editor">
      <div className="mesh-editor__canvas">
        {surfaceFixed ? (
          <DialogPreview>{stage(Math.max(0, fixedHeight))}</DialogPreview>
        ) : (
          <>
            <DialogPreview>
              <MeshResultPreview frame={frame} objectAspect={objectAspect} visible={visible} maxHeight={room ?? RESULT_MAX_HEIGHT} />
            </DialogPreview>
            <p className="hint" data-testid="mesh-surface-note">
              Arbeidsflaten får ikke plass til å stå fast øverst, så den står her. Fyllet slik det blir, står øverst.
            </p>
            {stage(SURFACE_MAX_HEIGHT)}
          </>
        )}
        {stretched && (
          <>
            <p className="hint" data-testid="mesh-stretch-note">
              Proporsjonene er så avlange at arbeidsflaten er strukket, så punktene kan flyttes.
              {surfaceFixed ? ' Fyllet blir slik:' : ''}
            </p>
            {surfaceFixed && (
              <MeshResultPreview frame={frame} objectAspect={objectAspect} visible={visible} maxHeight={RESULT_MAX_HEIGHT} />
            )}
          </>
        )}
        {cropped && (
          <p className="hint" data-testid="mesh-crop-note">
            Gradienten har egne proporsjoner: bare det stiplede feltet blir synlig i fyllet, resten beskjæres.
          </p>
        )}
        {shown.animation && (
          <p className="hint" data-testid="mesh-animated-note">
            Gradienten er animert. Punktene og linjene viser grunnbildet den beveger seg rundt, og det er det du endrer; de små prikkene viser hvor punktene er nå.
          </p>
        )}
      </div>

      <div className="mesh-editor__panel">
        <fieldset className="gradient-editor__panel" data-testid="mesh-node-panel">
          <legend>Punkt</legend>
          <label className="gradient-number">
            <span className="gradient-number__label">Valgt punkt</span>
            <select
              className="select"
              value={selected ?? ''}
              onChange={(event) => setSelection(event.target.value === '' ? null : Number(event.target.value))}
              data-testid="mesh-node-select"
            >
              <option value="">Ingen</option>
              {Array.from({ length: count }, (_, i) => (
                <option key={i} value={i}>{`Rad ${Math.floor(i / cols) + 1}, kolonne ${(i % cols) + 1}`}</option>
              ))}
            </select>
          </label>
          {selected === null ? (
            <p className="hint">Trykk på et punkt for å endre fargen. Dra punktene og håndtakene for å endre formen.</p>
          ) : (
            <>
              <MeshColorFields
                key={selected}
                color={shown.mesh.nodes[selected].color}
                onStart={startAdjust}
                onAdjust={(color) => adjust(setMeshNodeColor(value, selected, color))}
                onRelease={release}
                onCancel={cancelAdjust}
                onCommit={(color) => commit(setMeshNodeColor(value, selected, color))}
              />
              <MeshNodeRules
                value={value}
                shown={shown}
                index={selected}
                onStart={startAdjust}
                onAdjust={adjust}
                onRelease={release}
                onCancel={cancelAdjust}
                onCommit={commit}
              />
              <div className="gradient-editor__actions">
                <button
                  type="button"
                  className="btn btn--sm"
                  disabled={!hasManualHandles(shown, selected)}
                  onClick={() => commit(resetMeshHandles(value, selected))}
                  data-testid="mesh-node-auto-handles"
                >
                  Automatiske håndtak
                </button>
              </div>
            </>
          )}
        </fieldset>

        <fieldset className="gradient-editor__panel" data-testid="mesh-grid-panel">
          <legend>Rutenett</legend>
          <div className="gradient-editor__fields">
            <CountStepper label="Rader" value={rows} {...limits} onChange={(next) => resize(next, cols)} testId="mesh-rows" />
            <CountStepper label="Kolonner" value={cols} {...limits} onChange={(next) => resize(rows, next)} testId="mesh-cols" />
          </div>
          <div className="gradient-editor__fields">
            <span className="gradient-number__label">Blanding</span>
            <div className="segmented" role="group" aria-label="Blanding">
              {(Object.keys(BLEND_LABELS) as ColorInterpolation[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className="btn btn--sm"
                  aria-pressed={shown.mesh.interpolation === mode}
                  onClick={() => commit(setMeshInterpolation(value, mode))}
                  data-testid={`mesh-blend-${mode}`}
                >
                  {BLEND_LABELS[mode]}
                </button>
              ))}
            </div>
          </div>
          <div className="gradient-editor__actions">
            <button type="button" className="btn btn--sm" onClick={() => commit(resetMeshGeometry(value))} data-testid="mesh-reset-geometry">
              Rett ut rutenettet
            </button>
          </div>
        </fieldset>

        <MeshAnimationPanel
          value={value}
          shown={shown}
          playback={playback}
          onStart={startAdjust}
          onAdjust={adjust}
          onRelease={release}
          onCancel={cancelAdjust}
          onCommit={commit}
          onAnimate={() => {
            const { fill, simplified } = animateMesh(value, randomSeed())
            playback.restart()
            commit(fill)
            if (simplified) notify.info(`Animasjon bruker høyst ${GRID_LIMITS.animated.max} × ${GRID_LIMITS.animated.max} punkter, så rutenettet er forenklet.`)
          }}
          onFreeze={() => {
            commit(freezeMesh(value, playback.clock))
            playback.restart()
          }}
          onNewSeed={() => commit(setMeshAnimation(value, (a) => ({ ...a, seed: randomSeed() })))}
        />

        <fieldset className="gradient-editor__panel">
          <legend>Form</legend>
          <AspectField
            aspectRatio={shown.aspectRatio}
            objectAspect={objectAspect}
            onCommit={(ratio) => commit(setMeshAspectRatio(value, ratio))}
          />
        </fieldset>
      </div>
    </div>
  )
}

/** Et antall med − og +, innenfor grensene. */
function CountStepper({
  label,
  value,
  min,
  max,
  onChange,
  testId,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  testId: string
}) {
  return (
    <div className="mesh-stepper" role="group" aria-label={label}>
      <span className="gradient-number__label">{label}</span>
      <div className="mesh-stepper__controls">
        <button
          type="button"
          className="btn btn--sm btn--icon"
          aria-label={`Færre ${label.toLowerCase()}`}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
          data-testid={`${testId}-less`}
        >
          <Icon name="minus" size={14} />
        </button>
        <output className="mesh-stepper__value" data-testid={testId}>
          {value}
        </output>
        <button
          type="button"
          className="btn btn--sm btn--icon"
          aria-label={`Flere ${label.toLowerCase()}`}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
          data-testid={`${testId}-more`}
        >
          <Icon name="plus" size={14} />
        </button>
      </div>
    </div>
  )
}
