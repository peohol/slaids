/**
 * En glidebryter i mesh-editoren (§ 14.2): knutepunktenes farger og
 * animasjonens innstillinger.
 *
 * En bevegelse – pekeren ned til den slippes, eller en piltast ned til den
 * slippes – er ett utkast og blir ett angresteg (`onStart` … `onRelease`).
 * Avbryter nettleseren bevegelsen (rulling, tapt grep), lagres ingenting
 * (`onCancel`).
 */

import { useId, type ReactNode } from 'react'
import { sliderGestureProps } from '../sliderGesture'

export interface MeshSliderProps {
  label: string
  value: number
  min?: number
  max: number
  step: number
  /** Verdien slik den vises og leses opp. */
  shown: ReactNode
  /** Sporet; uten det et spor fylt fram til verdien. */
  background?: string
  /** En bevegelse begynner (pekeren eller en tast ned). */
  onStart: () => void
  /** Ett trinn: vises, men lagres ikke ennå. */
  onAdjust: (value: number) => void
  /** Bevegelsen er sluppet: utkastet blir én endring. */
  onRelease: () => void
  /** Nettleseren avbrøt bevegelsen: utkastet legges tilbake. */
  onCancel: () => void
  testId: string
}

export function MeshSlider({ label, value, min = 0, max, step, shown, background, onStart, onAdjust, onRelease, onCancel, testId }: MeshSliderProps) {
  const id = useId()
  const filled = max > min ? ((value - min) / (max - min)) * 100 : 0
  return (
    <div className="mesh-color__channel">
      <label htmlFor={id} className="mesh-color__label">
        {label}
      </label>
      <input
        id={id}
        type="range"
        className="mesh-color__range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{
          background:
            background ?? `linear-gradient(to right, var(--chrome-accent) ${filled}%, var(--chrome-swatch-edge) ${filled}%)`,
        }}
        aria-valuetext={String(shown)}
        onChange={(event) => onAdjust(Number(event.target.value))}
        {...sliderGestureProps({ onStart, onRelease, onCancel })}
        data-testid={testId}
      />
      <span className="mesh-color__value">{shown}</span>
    </div>
  )
}
