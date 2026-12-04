/**
 * Et lite sett navngitte trinn – Luft og Skriftstørrelse – som trykknapper.
 *
 * Begge er én kontinuerlig multiplikator i domenet; flaten tilbyr de navngitte
 * verdiene `domain/metrics.ts` erklærer, fordi agentkontrakten siterer den samme
 * listen. En lagret verdi mellom to trinn markerer det nærmeste.
 */

import type { ThemeScalePreset } from '../../../../domain/metrics'

/** Det trinnet som står nærmest den lagrede verdien. */
export function nearestPreset(current: number, presets: readonly ThemeScalePreset[]): ThemeScalePreset {
  return presets.reduce((best, step) =>
    Math.abs(step.value - current) < Math.abs(best.value - current) ? step : best,
  )
}

export function PresetButtons({
  presets,
  current,
  label,
  testId,
  onChoose,
}: {
  presets: readonly ThemeScalePreset[]
  current: number
  /** Gruppens navn for skjermlesere. */
  label: string
  /** Hver knapp får `<testId>-<verdi>`. */
  testId: string
  onChoose: (value: number) => void
}) {
  const nearest = nearestPreset(current, presets)
  return (
    <div className="segmented theme-presets" role="group" aria-label={label}>
      {presets.map((step) => {
        const chosen = step.value === nearest.value
        return (
          <button
            key={step.value}
            type="button"
            className={chosen ? 'btn btn--sm btn--active' : 'btn btn--sm'}
            data-testid={`${testId}-${step.value}`}
            aria-pressed={chosen}
            onClick={() => onChoose(step.value)}
          >
            {step.label}
          </button>
        )
      })}
    </div>
  )
}
