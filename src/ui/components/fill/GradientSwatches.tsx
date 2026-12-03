/**
 * Gradientene i biblioteket som fargeprøver. Et trykk velger en kopi av
 * definisjonen; den som er i bruk, er merket. En animert mesh-gradient vises
 * som stillbildet, merket som animert – synlig og i navnet (§ 14.2).
 */

import { fillCss, fillTextColor, isAnimatedFill, sameFill, type Fill } from '../../../domain/fill'
import type { LibraryGradient } from '../../../domain/gradientLibrary'
import { Icon } from '../Icon'

/** Navnet slik det leses opp og vises som verktøytips: med «animert» når den er det. */
export function gradientLabel(entry: LibraryGradient): string {
  return isAnimatedFill(entry.gradient) ? `${entry.name} (animert)` : entry.name
}

/** Merket på en animert gradient i en prøve. */
export function AnimatedMark({ fill }: { fill: Fill }) {
  if (!isAnimatedFill(fill)) return null
  return (
    <span className="gradient-swatch__animated" aria-hidden="true" data-testid="gradient-animated-mark">
      <Icon name="play" size={10} />
    </span>
  )
}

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
            aria-label={gradientLabel(entry)}
            title={gradientLabel(entry)}
            aria-pressed={selected}
            data-gradient-id={entry.id}
          >
            {selected && (
              <span style={{ color: fillTextColor(entry.gradient), display: 'flex' }}>
                <Icon name="check" size={14} />
              </span>
            )}
            <AnimatedMark fill={entry.gradient} />
          </button>
        )
      })}
    </div>
  )
}
