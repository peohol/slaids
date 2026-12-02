/**
 * Gradientene i biblioteket som fargeprøver. Et trykk velger en kopi av
 * definisjonen; den som er i bruk, er merket.
 */

import { fillCss, fillTextColor, sameFill, type Fill } from '../../../domain/fill'
import type { LibraryGradient } from '../../../domain/gradientLibrary'
import { Icon } from '../Icon'

export function GradientSwatches({
  entries,
  value,
  label,
  onSelect,
}: {
  entries: readonly LibraryGradient[]
  /** Fyllet som er i bruk, eller `null` når ingen av disse kan være det. */
  value: Fill | null
  label: string
  onSelect: (entry: LibraryGradient) => void
}) {
  return (
    <div className="gradient-swatches" role="group" aria-label={label}>
      {entries.map((entry) => {
        const selected = value !== null && sameFill(value, entry.gradient)
        return (
          <button
            key={entry.id}
            type="button"
            className={selected ? 'gradient-swatch gradient-swatch--active' : 'gradient-swatch'}
            style={{ background: fillCss(entry.gradient) }}
            onClick={() => onSelect(entry)}
            aria-label={entry.name}
            title={entry.name}
            aria-pressed={selected}
            data-gradient-id={entry.id}
          >
            {selected && (
              <span style={{ color: fillTextColor(entry.gradient), display: 'flex' }}>
                <Icon name="check" size={14} />
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
