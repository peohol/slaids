/**
 * Valget mellom nummererte henvisninger og forfatter–år.
 *
 * Det samme feltet står i brukerinnstillingene (standardvalget for nye
 * presentasjoner) og i presentasjonens referansevindu (valget for den ene
 * presentasjonen), så de to stedene kaller valgene det samme.
 */

import { useId } from 'react'
import type { CitationStyle } from '../../domain/types'

export const CITATION_STYLE_LABELS: Readonly<Record<CitationStyle, string>> = {
  numbered: 'Nummerert',
  'author-year': 'Forfatter, år',
}

const STYLES = Object.keys(CITATION_STYLE_LABELS) as CitationStyle[]

export function CitationStyleSelect({
  label,
  value,
  onChange,
  disabled = false,
  testId,
}: {
  label: string
  value: CitationStyle
  onChange: (style: CitationStyle) => void
  disabled?: boolean
  testId?: string
}) {
  // Etiketten peker på feltet i stedet for å omslutte det, så feltets navn
  // er bare etiketten og ikke også valgene («Forfatter, år»).
  const id = useId()
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="select"
        value={value}
        disabled={disabled}
        data-testid={testId}
        onChange={(event) => {
          const chosen = STYLES.find((style) => style === event.currentTarget.value)
          if (chosen) onChange(chosen)
        }}
      >
        {STYLES.map((style) => (
          <option key={style} value={style}>
            {CITATION_STYLE_LABELS[style]}
          </option>
        ))}
      </select>
    </div>
  )
}
