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
  /** `null`: feltet står tomt, fordi det ikke er ett tall å vise (flere valgte med ulike verdier). */
  value: number | null
  /** Skrives i feltet når det er tomt, som «ulik». */
  placeholder?: string
  onCommit: (value: number) => void
  /**
   * Tar piltastene i stedet for `onCommit`, med endringen, når ett felt gjelder
   * flere tall som skal endres hvert for seg. Er noe skrevet i feltet, regnes
   * det fra det, som ellers.
   */
  onStep?: (delta: number) => void
  /** Skrives etter tallet, som «%» eller «°». */
  unit?: string
  step?: number
  disabled?: boolean
  format?: (value: number) => string
  /** Etiketten står allerede ved siden av (en glidebryter for det samme tallet): bare skjermlesere hører den her. */
  hideLabel?: boolean
  /**
   * Tallet piltastene går til fra `current`, når trinnene ikke er like store
   * (som uskarphetens 0, 1, 2, 4 … px). Uten den går de `step` (ti med Shift).
   */
  stepper?: (current: number, direction: 1 | -1, large: boolean) => number
  testId?: string
}

export function NumberField({
  label,
  value,
  placeholder,
  onCommit,
  onStep,
  unit,
  step = 1,
  disabled = false,
  format = formatNumber,
  hideLabel = false,
  stepper,
  testId,
}: NumberFieldProps) {
  const id = useId()
  /** Det som er skrevet i feltet og ikke lagret ennå; `null` viser verdien utenfra. */
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? (value === null ? '' : format(value))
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
          placeholder={placeholder}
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
              const direction = event.key === 'ArrowUp' ? 1 : -1
              const size = event.shiftKey ? step * 10 : step
              if (onStep && draft === null) {
                onStep(direction * size)
                return
              }
              const current = parseNumber(text) ?? value ?? 0
              commit(stepper ? stepper(current, direction, event.shiftKey) : current + direction * size)
            }
          }}
        />
        {unit && <span className="gradient-number__unit">{unit}</span>}
      </span>
    </label>
  )
}
