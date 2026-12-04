/**
 * Et valg mellom noen få utseender, der et lite bilde av hvert er valget.
 *
 * Vanlige radioknapper med bildet som etikett: nettleseren gir gruppen ett
 * tabulatorstopp, piltastene flytter og velger, og en skjermleser hører valget
 * slik den hører alle andre radioknapper. Bildet har ingen tekst, så hvert valg
 * har et tilgjengelig navn (`labels`), som også er verktøytipset.
 */

import type { ReactNode } from 'react'

export function LookChoices<T extends string>({
  name,
  label,
  options,
  labels,
  value,
  testId,
  onChange,
  picture,
}: {
  /** Radioknappenes felles navn. */
  name: string
  /** Gruppens navn for skjermlesere. */
  label: string
  options: readonly T[]
  labels: Record<T, string>
  value: T
  /** Hvert valg får `<testId>-<valg>`. */
  testId: string
  onChange: (value: T) => void
  picture: (option: T) => ReactNode
}) {
  return (
    <div className="theme-looks" role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const chosen = value === option
        return (
          <label
            key={option}
            title={labels[option]}
            className={chosen ? 'btn card-look-choice btn--active' : 'btn card-look-choice'}
            data-testid={`${testId}-${option}`}
          >
            <input
              type="radio"
              name={name}
              className="card-look-choice__input"
              value={option}
              checked={chosen}
              aria-label={labels[option]}
              onChange={() => onChange(option)}
            />
            {picture(option)}
          </label>
        )
      })}
    </div>
  )
}
