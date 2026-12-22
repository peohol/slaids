/** Små byggeklosser i arbeidsflaten, med appens egne klasser. */

import { useId, useState, type ReactNode } from 'react'
import { Icon } from '../../../../src/ui/components/Icon'
import type { IconName } from '../../../../src/ui/components/Icon'
import { MenuButton } from '../../../../src/ui/components/MenuButton'
import { moveProgress, EASING_LABELS } from '../model/easing'
import { EASINGS, type Easing } from '../model/types'

export function Group({
  id,
  title,
  actions,
  children,
  muted = false,
}: {
  id: string
  title: string
  actions?: ReactNode
  children: ReactNode
  muted?: boolean
}) {
  return (
    <fieldset className="theme-group kf-group" data-testid={`kf-group-${id}`} data-muted={muted || undefined}>
      <legend className="theme-group__legend">
        <span className="theme-group__title">{title}</span>
        {actions && <span className="theme-group__actions">{actions}</span>}
      </legend>
      <div className="theme-group__body">{children}</div>
    </fieldset>
  )
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  testId,
}: {
  label: string
  /** `null` når det som er valgt har forskjellige verdier. */
  value: T | null
  options: readonly { value: T; label: string; icon?: IconName }[]
  onChange: (value: T) => void
  testId?: string
}) {
  return (
    <div className="steps-segmented" role="group" aria-label={label} data-testid={testId}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="steps-segmented__option"
          aria-pressed={value === option.value}
          aria-label={option.icon ? option.label : undefined}
          title={option.icon ? option.label : undefined}
          onClick={() => onChange(option.value)}
        >
          {option.icon ? <Icon name={option.icon} size={14} /> : option.label}
        </button>
      ))}
    </div>
  )
}

/** Et tall som tas i bruk mens det skrives ferdig: Enter, piltastene eller når feltet forlates. */
export function NumberInput({
  label,
  value,
  unit,
  step = 1,
  decimals = 0,
  width = 64,
  placeholder,
  onCommit,
  testId,
  hideLabel = false,
}: {
  label: string
  value: number | null
  unit?: string
  step?: number
  decimals?: number
  width?: number
  placeholder?: string
  onCommit: (value: number) => void
  testId?: string
  hideLabel?: boolean
}) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const text = value === null ? '' : String(Number(value.toFixed(decimals))).replace('.', ',')
  const finish = (source: string): void => {
    setDraft(null)
    const parsed = Number(source.trim().replace(/\s/g, '').replace(',', '.').replace('−', '-'))
    if (source.trim() !== '' && Number.isFinite(parsed) && parsed !== value) onCommit(parsed)
  }
  return (
    <span className="kf-number">
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : 'kf-number__label'}>
        {label}
      </label>
      <input
        id={id}
        className="input input--sm"
        style={{ width }}
        inputMode="decimal"
        autoComplete="off"
        value={draft ?? text}
        placeholder={placeholder}
        data-testid={testId}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.target.select()}
        onBlur={() => draft !== null && finish(draft)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') finish(event.currentTarget.value)
          else if (event.key === 'Escape') setDraft(null)
          else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            const by = (event.key === 'ArrowUp' ? step : -step) * (event.shiftKey ? 10 : 1)
            setDraft(null)
            onCommit(Number(((value ?? 0) + by).toFixed(decimals)))
          } else return
          event.stopPropagation()
        }}
      />
      {unit && <span className="kf-number__unit">{unit}</span>}
    </span>
  )
}

/** Glidebryter med gjeldende verdi fylt. Hele draget er én endring. */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  mixed = false,
  valueText,
  onChange,
  onDone,
  testId,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  mixed?: boolean
  valueText: string
  onChange: (value: number) => void
  onDone: () => void
  testId?: string
}) {
  const filled = mixed ? 0 : ((value - min) / (max - min)) * 100
  return (
    <input
      type="range"
      className="range-control__range kf-slider"
      aria-label={label}
      aria-valuetext={valueText}
      min={min}
      max={max}
      step={step}
      value={value}
      data-testid={testId}
      style={{ background: `linear-gradient(to right, var(--chrome-accent) ${filled}%, var(--chrome-swatch-edge) ${filled}%)` }}
      onChange={(event) => onChange(Number(event.target.value))}
      onPointerUp={onDone}
      onKeyUp={onDone}
      onBlur={onDone}
    />
  )
}

function easingPath(easing: Easing): string {
  const points = Array.from({ length: 25 }, (_, i) => {
    const t = i / 24
    return `${(2 + t * 24).toFixed(1)} ${(17 - moveProgress(easing, t) * 13).toFixed(1)}`
  })
  return `M${points.join('L')}`
}

function EasingCurve({ easing }: { easing: Easing }) {
  return (
    <svg width="28" height="20" viewBox="0 0 28 20" aria-hidden="true" className="kf-curve">
      <path d={easingPath(easing)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

export function EasingPicker({ value, onChange }: { value: Easing | null; onChange: (value: Easing) => void }) {
  return (
    <div className="kf-easings" role="group" aria-label="Forløp">
      {EASINGS.map((easing) => (
        <button
          key={easing}
          type="button"
          className="kf-easing"
          aria-pressed={value === easing}
          title={EASING_LABELS[easing]}
          aria-label={EASING_LABELS[easing]}
          onClick={() => onChange(easing)}
        >
          <EasingCurve easing={easing} />
        </button>
      ))}
      <span className="kf-easings__name">{value ? EASING_LABELS[value] : 'Forskjellige'}</span>
    </div>
  )
}

/** «Bruk på flere nøkkelbilder» for én egenskap. */
export function SpreadMenu({
  id,
  property,
  onSpread,
  onReset,
  disabled,
}: {
  id: string
  property: string
  onSpread: (scope: 'following' | 'all') => void
  onReset?: () => void
  disabled?: boolean
}) {
  return (
    <>
      {onReset && (
        <button
          type="button"
          className="btn btn--ghost btn--icon btn--sm theme-group__reset"
          title={`Tilbakestill ${property}`}
          aria-label={`Tilbakestill ${property}`}
          disabled={disabled}
          onClick={onReset}
        >
          <Icon name="reset" size={13} />
        </button>
      )}
      <MenuButton
        id={`spread-${id}`}
        label={`Bruk ${property} på flere nøkkelbilder`}
        title={`Bruk ${property} også på`}
        tooltip="Bruk på flere nøkkelbilder"
        icon="more"
        className="btn--ghost btn--icon menu-button--icon"
        entries={() => [
          { kind: 'action', id: 'following', label: 'Alle etterfølgende nøkkelbilder', onSelect: () => onSpread('following') },
          { kind: 'action', id: 'all', label: 'Alle nøkkelbildene på sliden', onSelect: () => onSpread('all') },
        ]}
      />
    </>
  )
}
