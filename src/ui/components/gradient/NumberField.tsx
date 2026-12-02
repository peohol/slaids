/**
 * Et tallfelt som lagrer når man er ferdig med det: ved Enter, eller når
 * fokus forlater feltet. Piltastene opp og ned endrer tallet ett trinn (ti med
 * Shift) og lagrer med en gang. Det som ikke er et tall, rulles tilbake.
 *
 * Feltet er tekst, ikke `type="number"`, så et desimalkomma virker slik en
 * norsk leser skriver det.
 */

import { useId, useState } from 'react'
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
  testId,
}: NumberFieldProps) {
  const id = useId()
  /** Det som er skrevet i feltet og ikke lagret ennå; `null` viser verdien utenfra. */
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? format(value)

  const commit = (next: number | null) => {
    setDraft(null)
    if (next !== null && next !== value) onCommit(next)
  }

  return (
    <label className="gradient-number" htmlFor={id}>
      <span className="gradient-number__label">{label}</span>
      <span className="gradient-number__box">
        <input
          id={id}
          className="input gradient-number__input"
          type="text"
          inputMode="decimal"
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
            if (event.key === 'Escape' && draft !== null) {
              // Det som var skrevet, forkastes.
              setDraft(null)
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
