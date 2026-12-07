/**
 * En kompakt glidebryter med tallfelt for ett tall i presentasjonen – den
 * felles kontrollen i temaarbeidsflaten (§ 15.6 A) for skygger, effekter,
 * størrelser og alt annet som stilles med et tall.
 *
 * Et drag vises straks på sliden med den samme kommandoen som lagrer, og blir
 * ett angresteg når det slippes; Escape og en avbrutt peker legger utkastet
 * tilbake (`usePresentationSlider`). Tallfeltet lagrer når man er ferdig med
 * det, så alt kan stilles uten å dra – med tastatur og på en telefon også.
 *
 * Skalaen er enten jevne trinn (`min`, `max`, `step`) eller en fast liste med
 * trinn (`steps`). Glidebryteren, piltastene og tallfeltet bruker de samme
 * trinnene; et tall skrevet mellom to trinn lagres som det nærmeste. En verdi
 * utenfor trinnene – en eldre verdi som skal bevares (§ 15.6 D) – vises som
 * den er og merkes «Eldre verdi», og endres først når brukeren endrer den.
 *
 * Verdien er alltid i visningens enhet (prosent, px …); kommandoen gjør den
 * om til det dokumentet lagrer.
 */

import { useId, type ReactNode } from 'react'
import type { Result } from '../../../domain/result'
import type { Presentation } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'
import { NumberField } from '../gradient/NumberField'
import { formatNumber } from '../gradient/format'
import { sliderGestureProps } from '../sliderGesture'
import { usePresentationSlider } from '../surface/usePresentationSlider'
import { ladderScale, linearScale, type RangeScale } from './rangeScale'

/** Hvordan en verdi settes i dokumentet. Brukt både for utkastet og for lagringen. */
export type RangeCommand = (presentation: Presentation, value: number) => Result<Presentation>

interface RangeControlBase {
  label: string
  /** Verdien som vises nå, i visningens enhet. */
  value: number
  /** Skrives etter tallet, som «%» eller «px». */
  unit?: string
  disabled?: boolean
  command: RangeCommand
  /** Hva kontrollen endrer, som en nøkkel. En bevegelse er bundet til målet den begynte på. */
  target: string
  /** Navnet endringen står under i angrehistorikken. */
  historyLabel: string
  testId: string
  /** Kontroller ved siden av etiketten, som en koblingsknapp (`LinkToggle`). */
  adornment?: ReactNode
  /** Det skjermlesere hører etter verdien, som «følger fellesverdien». */
  valueNote?: string
  /**
   * Hva en verdi mellom trinnene er. `'legacy'` (standard): en eldre verdi som
   * merkes og beholdes, mens et tall som skrives, legges på nærmeste trinn.
   * `'exact'`: enhver hel verdi innenfor grensene er like gyldig – trinnene er
   * bare glidebryterens stopp – så den merkes ikke, og et tall som skrives,
   * lagres som det er.
   */
  offScale?: 'legacy' | 'exact'
}

export type RangeControlProps = RangeControlBase &
  ({ steps: readonly number[]; min?: never; max?: never; step?: never } | { steps?: never; min: number; max: number; step: number })

/** Skalaen kontrollen går langs. Eksportert for testene og for kontroller som trenger samme trinn. */
export function rangeScaleOf(props: Pick<RangeControlProps, 'steps' | 'min' | 'max' | 'step'>): RangeScale {
  return props.steps ? ladderScale(props.steps) : linearScale(props.min!, props.max!, props.step!)
}

export function RangeControl(props: RangeControlProps) {
  const { label, value, unit, disabled = false, command, target, historyLabel, testId, adornment, valueNote } = props
  const exact = props.offScale === 'exact'
  const id = useId()
  const scale = rangeScaleOf(props)
  const run = useEditorStore((state) => state.run)
  const slider = usePresentationSlider<number>(historyLabel, command, { value, target })
  const position = scale.positionOf(value)
  const legacy = !exact && !scale.isOnScale(value)
  const filled = scale.positions > 1 ? (position / (scale.positions - 1)) * 100 : 0
  const text = [`${formatNumber(value)}${unit ? ` ${unit}` : ''}`, legacy ? 'eldre verdi' : null, valueNote ?? null]
    .filter(Boolean)
    .join(', ')

  const commit = (next: number) => {
    const lowest = scale.valueAt(0)
    const highest = scale.valueAt(scale.positions - 1)
    const snapped = exact ? Math.round(Math.min(highest, Math.max(lowest, next))) : scale.snap(next)
    if (snapped !== value) run(historyLabel, (presentation) => command(presentation, snapped))
  }

  return (
    <div className="range-control" data-testid={testId} data-disabled={disabled || undefined}>
      <div className="range-control__head">
        <label htmlFor={id} className="range-control__label">
          {label}
        </label>
        {legacy && (
          <span className="range-control__legacy" title="Verdien er fra før de nye trinnene, og beholdes til du endrer den.">
            Eldre verdi
          </span>
        )}
        {adornment}
      </div>
      <input
        id={id}
        type="range"
        className="range-control__range"
        min={0}
        max={scale.positions - 1}
        step={1}
        value={position}
        disabled={disabled}
        style={{
          background: `linear-gradient(to right, var(--chrome-accent) ${filled}%, var(--chrome-swatch-edge) ${filled}%)`,
        }}
        aria-valuetext={text}
        onChange={(event) => slider.onAdjust(scale.valueAt(Number(event.target.value)))}
        {...sliderGestureProps(slider)}
        data-testid={`${testId}-slider`}
      />
      <NumberField
        label={label}
        hideLabel
        value={value}
        unit={unit}
        disabled={disabled}
        stepper={scale.step}
        onCommit={commit}
        testId={`${testId}-number`}
      />
    </div>
  )
}
