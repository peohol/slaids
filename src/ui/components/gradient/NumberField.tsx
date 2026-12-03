/**
 * Et tallfelt som lagrer når man er ferdig med det: ved Enter, eller når
 * fokus forlater feltet. Piltastene opp og ned endrer tallet ett trinn (ti med
 * Shift) og lagrer med en gang. Escape forkaster det som er skrevet, og det
 * som ikke er et tall, rulles tilbake.
 *
 * Feltet er tekst, ikke `type="number"`, så et desimalkomma virker slik en
 * norsk leser skriver det.
 */

import { useEffect, useId, useRef, useState } from 'react'
import { claimEscape } from './claimEscape'
import { formatNumber, parseNumber } from './format'

export interface NumberFieldProps {
  label: string
  value: number
  onCommit: (value: number) => void
  /** Skrives etter tallet, som «%» eller «°». */
  unit?: string
  step?: number
  disabled?: boolean
  format?: (value: number) => string
  /** Etiketten står allerede ved siden av (en glidebryter for det samme tallet): bare skjermlesere hører den her. */
  hideLabel?: boolean
  testId?: string
}

export function NumberField({
  label,
  value,
  onCommit,
  unit,
  step = 1,
  disabled = false,
  format = formatNumber,
  hideLabel = false,
  testId,
}: NumberFieldProps) {
  const id = useId()
  /** Det som er skrevet i feltet og ikke lagret ennå; `null` viser verdien utenfra. */
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? format(value)
  const input = useRef<HTMLInputElement>(null)
  const editing = draft !== null

  // Escape forkaster det som er skrevet – og bare det: dialogen rundt feltet
  // skal ikke lukkes av det samme tastetrykket.
  useEffect(() => {
    if (!editing) return
    return claimEscape((event) => {
      if (event.target !== input.current) return false
      setDraft(null)
      return true
    })
  }, [editing])

  const commit = (next: number | null) => {
    setDraft(null)
    if (next !== null && next !== value) onCommit(next)
  }

  return (
    <label className="gradient-number" htmlFor={id}>
      {!hideLabel && <span className="gradient-number__label">{label}</span>}
      <span className="gradient-number__box">
        <input
          id={id}
          ref={input}
          className="input gradient-number__input"
          type="text"
          inputMode="decimal"
          aria-label={hideLabel ? label : undefined}
          value={text}
          disabled={disabled}
          data-testid={testId}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => {
            if (draft !== null) commit(parseNumber(draft))
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commit(parseNumber(text))
              return
            }
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              const current = parseNumber(text) ?? value
              const size = event.shiftKey ? step * 10 : step
              const next = current + (event.key === 'ArrowUp' ? size : -size)
              commit(next)
            }
          }}
        />
        {unit && <span className="gradient-number__unit">{unit}</span>}
      </span>
    </label>
  )
}
