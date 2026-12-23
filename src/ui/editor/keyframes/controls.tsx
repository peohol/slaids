/** Små byggeklosser i arbeidsflaten «Nøkkelbilder» (§ 24.2 J). */

import type { ReactNode } from 'react'
import { easingProgress } from '../../../domain/keyframes/easing'
import { KEYFRAME_EASINGS } from '../../../domain/keyframes/model'
import type { KeyframeEasing } from '../../../domain/keyframes/types'
import type { Result } from '../../../domain/result'
import type { Presentation } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'
import { NumberField } from '../../components/gradient/NumberField'
import { Icon, type IconName } from '../../components/Icon'
import { usePresentationSlider } from '../../components/surface/usePresentationSlider'
import { useFineSlider } from '../../components/useFineSlider'
import { EASING_LABELS, seconds } from './labels'

/** Verdiene er forskjellige for det som er valgt. */
export const MIXED = 'Forskjellige'

type Command<T> = (value: T) => (presentation: Presentation) => Result<Presentation>

/** Valg side om side, der det valgte er trykket inn. Uten `value` er ingen det. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  testId,
}: {
  label: string
  /** `undefined` når det som er valgt har forskjellige verdier. */
  value: T | undefined
  options: readonly { value: T; label: string; icon?: IconName }[]
  onChange: (value: T) => void
  testId?: string
}) {
  return (
    <div className="kf-segmented" role="group" aria-label={label} data-testid={testId}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="kf-segmented__option"
          aria-pressed={value === option.value}
          aria-label={option.icon ? option.label : undefined}
          title={option.icon ? option.label : undefined}
          data-value={option.value}
          onClick={() => onChange(option.value)}
        >
          {option.icon ? <Icon name={option.icon} size={14} /> : option.label}
        </button>
      ))}
    </div>
  )
}

/**
 * Glidebryter der hele bevegelsen er ett utkast på scenen og ett angresteg.
 * Er verdien ulik for det som er valgt, er sporet tomt til den settes likt.
 */
export function DraftSlider({
  label,
  value,
  rest,
  min,
  max,
  step,
  text,
  historyLabel,
  target,
  command,
  testId,
}: {
  label: string
  value: number | undefined
  /** Hvor håndtaket står når verdien er ulik. */
  rest: number
  min: number
  max: number
  step: number
  text: (value: number) => string
  historyLabel: string
  /** Hva bryteren endrer. Et nytt mål avbryter en bevegelse på det forrige. */
  target: string
  command: Command<number>
  testId: string
}) {
  const slider = usePresentationSlider<number | undefined>(
    historyLabel,
    (presentation, next) => command(next ?? rest)(presentation),
    { value, target },
  )
  const drag = useFineSlider(slider, { min, max, step })
  const at = Math.min(max, Math.max(min, value ?? rest))
  const filled = value === undefined ? 0 : ((at - min) / (max - min)) * 100
  return (
    <input
      type="range"
      className="range-control__range kf-slider"
      aria-label={label}
      aria-valuetext={value === undefined ? MIXED : text(value)}
      min={min}
      max={max}
      step={step}
      value={at}
      style={{ background: `linear-gradient(to right, var(--chrome-accent) ${filled}%, var(--chrome-swatch-edge) ${filled}%)` }}
      data-testid={testId}
      title="Hold Shift mens du drar for å gå saktere"
      {...drag}
    />
  )
}

const SLIDER_STEP_MS = 100
const DURATIONS_MS = [0, 300, 600, 1000, 2000]

/** Et tall i sekunder som lagres i millisekunder, holdt innenfor `min` og `max`. */
export function SecondsField({
  label,
  hideLabel,
  value,
  min = 0,
  max,
  onCommit,
  testId,
}: {
  label: string
  hideLabel?: boolean
  value: number | undefined
  min?: number
  max: number
  onCommit: (ms: number) => void
  testId: string
}) {
  return (
    <NumberField
      label={label}
      hideLabel={hideLabel}
      value={value === undefined ? null : value / 1000}
      placeholder="ulik"
      unit="s"
      step={0.1}
      testId={testId}
      onCommit={(next) => onCommit(Math.round(Math.min(max, Math.max(min, next * 1000))))}
    />
  )
}

/** Varigheten på en bevegelse eller en overgang: glidebryter og tallfelt i sekunder, over de samme grensene. */
export function DurationControl({
  value,
  min = 0,
  max,
  historyLabel,
  target,
  command,
  choices = false,
  testId = 'keyframe-duration',
}: {
  value: number | undefined
  min?: number
  max: number
  historyLabel: string
  target: string
  command: Command<number>
  /** Vis hurtigvalgene under. */
  choices?: boolean
  testId?: string
}) {
  const run = useEditorStore((state) => state.run)
  const set = (ms: number): void => void run(historyLabel, command(ms))
  return (
    <div className="kf-control">
      <div className="kf-line">
        <span className="kf-line__label">Varighet</span>
        <DraftSlider
          label="Varighet"
          value={value}
          rest={min}
          min={min}
          max={max}
          step={SLIDER_STEP_MS}
          text={seconds}
          historyLabel={historyLabel}
          target={target}
          command={command}
          testId={`${testId}-slider`}
        />
        <SecondsField label="Varighet" hideLabel value={value} min={min} max={max} onCommit={set} testId={testId} />
      </div>
      {choices && (
        <div className="kf-quick">
          {DURATIONS_MS.map((ms) => (
            <button key={ms} type="button" className="kf-chip" aria-pressed={ms === value} onClick={() => set(ms)}>
              {ms === 0 ? 'Med en gang' : seconds(ms)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const CURVE_POINTS = 24

/** Kurven tegnet i 28 × 20, med plass over for den som går forbi målet. */
function curvePath(easing: KeyframeEasing): string {
  const points = Array.from({ length: CURVE_POINTS + 1 }, (_, i) => {
    const time = i / CURVE_POINTS
    return `${(2 + time * 24).toFixed(1)} ${(17 - easingProgress(easing, time) * 13).toFixed(1)}`
  })
  return `M${points.join('L')}`
}
const CURVES = KEYFRAME_EASINGS.map((easing) => ({ easing, path: curvePath(easing) }))

export function EasingPicker({ value, onChange }: { value: KeyframeEasing | undefined; onChange: (value: KeyframeEasing) => void }) {
  return (
    <div className="kf-easings" role="group" aria-label="Forløp" data-testid="keyframe-easing">
      {CURVES.map(({ easing, path }) => (
        <button
          key={easing}
          type="button"
          className="kf-easing"
          aria-pressed={value === easing}
          title={EASING_LABELS[easing]}
          aria-label={EASING_LABELS[easing]}
          data-value={easing}
          onClick={() => onChange(easing)}
        >
          <svg width="28" height="20" viewBox="0 0 28 20" aria-hidden="true">
            <path d={path} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      ))}
      <span className="kf-easings__name">{value ? EASING_LABELS[value] : MIXED}</span>
    </div>
  )
}

export const Note = ({ children }: { children: ReactNode }) => <span className="kf-note">{children}</span>
