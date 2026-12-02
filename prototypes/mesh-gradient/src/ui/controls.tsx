/**
 * Små, gjenbrukbare kontroller for panelet.
 */

import { useId, type ReactNode } from 'react'

interface SliderProps {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  /** Hvordan verdien vises ved siden av etiketten. */
  format?: (value: number) => string
  hint?: string
  /** CSS-bakgrunn for sporet (fargesliderne viser fargene de gir). */
  track?: string
  disabled?: boolean
}

export function Slider({ label, value, min, max, step = 0.01, onChange, format, hint, track, disabled }: SliderProps) {
  const id = useId()
  return (
    <div className={`field slider${disabled ? ' is-disabled' : ''}`}>
      <div className="field-head">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{format ? format(value) : value.toFixed(2)}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={track ? ({ '--track': track } as React.CSSProperties) : undefined}
        className={track ? 'has-track' : undefined}
      />
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  )
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const id = useId()
  return (
    <div className="field toggle">
      <label htmlFor={id}>
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  )
}

export function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="field stepper">
      <span className="stepper-label">{label}</span>
      <div className="stepper-controls" role="group" aria-label={label}>
        <button type="button" onClick={() => onChange(value - 1)} disabled={value <= min} aria-label={`Færre (${label.toLowerCase()})`}>
          −
        </button>
        <output>{value}</output>
        <button type="button" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={`Flere (${label.toLowerCase()})`}>
          +
        </button>
      </div>
    </div>
  )
}

export function Section({ title, children, open = true, className }: { title: string; children: ReactNode; open?: boolean; className?: string }) {
  return (
    <details className={`section${className ? ` ${className}` : ''}`} open={open}>
      <summary>{title}</summary>
      <div className="section-body">{children}</div>
    </details>
  )
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { id: T; label: string }[]
  value: T
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === value} className={o.id === value ? 'is-active' : ''} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export const percent = (v: number) => `${Math.round(v * 100)} %`
export const degrees = (v: number) => `±${Math.round(v)}°`
export const speedText = (v: number) => (v === 0 ? 'står stille' : `${v.toFixed(2).replace('.', ',')}×`)
