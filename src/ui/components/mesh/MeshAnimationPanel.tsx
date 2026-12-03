/**
 * Animasjonen i mesh-editoren (§ 14.2, etappe 3), med prototypens
 * innstillinger: «Animer» gjør en statisk gradient animert, avspillingen
 * styres her, «Ny variasjon» gir et nytt forløp med de samme innstillingene,
 * og «Frys» gjør bildet som vises, til en statisk gradient.
 *
 * Hver glidebryter er ett utkast bundet til bevegelsen (`MeshSlider`), og
 * hver knapp én endring – ett angresteg hver, som resten av editoren.
 */

import { LOOP_DURATION_LIMITS, MAX_CHROMA_VARIATION, MAX_HUE_VARIATION, MAX_LIGHTNESS_VARIATION, MAX_SPEED, type AnimationSettings } from '../../../domain/mesh'
import type { MeshFill } from '../../../domain/meshFill'
import { setMeshAnimation } from '../../../domain/meshEdit'
import type { EditorPlayback } from './useEditorPlayback'
import { MeshSlider } from './MeshSlider'

export interface MeshAnimationPanelProps {
  /** Det endringene regnes fra. */
  value: MeshFill
  /** Det som vises: utkastet under en bevegelse, ellers fyllet. */
  shown: MeshFill
  playback: EditorPlayback
  onStart: () => void
  onAdjust: (fill: MeshFill) => void
  onRelease: () => void
  onCancel: () => void
  onCommit: (fill: MeshFill) => void
  onAnimate: () => void
  onFreeze: () => void
  onNewSeed: () => void
}

/** Lengste løkke som kan velges med glidebryteren; lengre kan importeres. */
const LOOP_SLIDER_MAX = 120

const percent = (v: number) => `${Math.round(v * 100)} %`
const degrees = (v: number) => `±${Math.round(v)}°`
const speed = (v: number) => (v === 0 ? 'står stille' : `${v.toFixed(2).replace('.', ',')}×`)
const plusMinus = (v: number, digits: number) => `±${v.toFixed(digits).replace('.', ',')}`

/** Hvor langt avspillingen er kommet, som m:ss. */
export function playbackTime(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

type Section = 'motion' | 'color'

export function MeshAnimationPanel({
  value,
  shown,
  playback,
  onStart,
  onAdjust,
  onRelease,
  onCancel,
  onCommit,
  onAnimate,
  onFreeze,
  onNewSeed,
}: MeshAnimationPanelProps) {
  const animation = shown.animation
  if (!animation) {
    return (
      <fieldset className="gradient-editor__panel" data-testid="mesh-animation-panel">
        <legend>Animasjon</legend>
        <p className="hint">Gradienten står stille. «Animer» lar punktene og fargene bevege seg rolig rundt det du har laget.</p>
        <div className="gradient-editor__actions">
          <button type="button" className="btn btn--sm" onClick={onAnimate} data-testid="mesh-animate">
            Animer
          </button>
        </div>
      </fieldset>
    )
  }

  const gesture = { onStart, onRelease, onCancel }
  const adjust = (update: (animation: AnimationSettings) => AnimationSettings) => onAdjust(setMeshAnimation(value, update))
  const slider = <K extends string>(
    section: Section,
    key: K,
    label: string,
    max: number,
    step: number,
    format: (v: number) => string,
  ) => {
    const current = (animation[section] as unknown as Record<K, number>)[key]
    return (
      <MeshSlider
        label={label}
        value={current}
        max={max}
        step={step}
        shown={format(current)}
        onAdjust={(next) => adjust((a) => ({ ...a, [section]: { ...a[section], [key]: next } }))}
        {...gesture}
        testId={`mesh-${section}-${key}`}
      />
    )
  }

  return (
    <fieldset className="gradient-editor__panel" data-testid="mesh-animation-panel">
      <legend>Animasjon</legend>
      <div className="gradient-editor__actions">
        <button
          type="button"
          className="btn btn--sm"
          aria-pressed={playback.playing}
          onClick={() => playback.setPlaying(!playback.playing)}
          data-testid="mesh-play"
        >
          {playback.playing ? 'Pause' : 'Spill av'}
        </button>
        <span className="hint mesh-animation__time" aria-live="off" data-testid="mesh-time">
          {playbackTime(playback.time)}
        </span>
        <button type="button" className="btn btn--sm" onClick={onNewSeed} title="Samme innstillinger, et nytt forløp" data-testid="mesh-new-seed">
          Ny variasjon
        </button>
        <button
          type="button"
          className="btn btn--sm"
          onClick={onFreeze}
          title="Gjør bildet som vises nå, til en gradient som står stille"
          data-testid="mesh-freeze"
        >
          Frys
        </button>
      </div>

      <h4 className="mesh-animation__heading">Bevegelse</h4>
      {slider('motion', 'amplitudeX', 'Vannrett', 1, 0.01, percent)}
      {slider('motion', 'amplitudeY', 'Loddrett', 1, 0.01, percent)}
      {slider('motion', 'speed', 'Hastighet', MAX_SPEED, 0.05, speed)}

      <h4 className="mesh-animation__heading">Farger</h4>
      {slider('color', 'hue', 'Fargetone', MAX_HUE_VARIATION, 1, degrees)}
      {slider('color', 'chroma', 'Fargestyrke', MAX_CHROMA_VARIATION, 0.002, (v) => plusMinus(v, 3))}
      {slider('color', 'lightness', 'Lyshet', MAX_LIGHTNESS_VARIATION, 0.005, (v) => `±${Math.round(v * 100)} %`)}
      {slider('color', 'speed', 'Hastighet', MAX_SPEED, 0.05, speed)}

      <details className="mesh-animation__more">
        <summary>Avansert</summary>
        {slider('motion', 'correlation', 'Samspill i bevegelsen', 1, 0.01, percent)}
        {slider('motion', 'repulsion', 'Frastøtning', 1, 0.01, percent)}
        {slider('color', 'correlation', 'Samspill i fargene', 1, 0.01, percent)}
        <label className="mesh-animation__toggle">
          <input
            type="checkbox"
            checked={animation.loop.enabled}
            onChange={(event) => onCommit(setMeshAnimation(value, (a) => ({ ...a, loop: { ...a.loop, enabled: event.target.checked } })))}
            data-testid="mesh-loop"
          />
          Sømløs løkke
        </label>
        {animation.loop.enabled && (
          <MeshSlider
            label="Løkkens varighet"
            value={animation.loop.duration}
            min={LOOP_DURATION_LIMITS.min}
            max={Math.max(LOOP_SLIDER_MAX, animation.loop.duration)}
            step={1}
            shown={`${Math.round(animation.loop.duration)} s`}
            onAdjust={(duration) => adjust((a) => ({ ...a, loop: { ...a.loop, duration } }))}
            {...gesture}
            testId="mesh-loop-duration"
          />
        )}
      </details>
    </fieldset>
  )
}
