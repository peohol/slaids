/**
 * Bakgrunnseffektene for én type flate (§ 14.3): «Opasitet» i prosent,
 * «Bakgrunnsuskarphet» i px og «Bakgrunnslysstyrke» i prosent (100 % er
 * nøytral), hver med en glidebryter og et tallfelt. Felles for temaeditoren og egenskapspanelet.
 *
 * Et drag vises straks på sliden, tegnet av den samme rendreren, og blir ett
 * angresteg når det slippes; Escape legger det tilbake
 * (`usePresentationSlider`). Tallfeltet lagrer når man er ferdig med det, så
 * alt kan stilles uten å dra – på en telefon også.
 *
 * I egenskapspanelet har hver egenskap «Standard» ved navnet: den er trykket
 * inn når kortet arver temaets verdi, og et trykk på den gir arven tilbake.
 * Glidebryteren og tallfeltet står på linjen under, så de får plass også i
 * et smalt panel.
 */

import { useId } from 'react'
import {
  SURFACE_BLUR_RANGE,
  SURFACE_BRIGHTNESS_RANGE,
  SURFACE_OPACITY_RANGE,
  SURFACE_PROPERTIES,
  type SurfaceEffect,
  type SurfaceProperty,
  type ThemeSurfaceGroup,
} from '../../../domain/surfaceEffect'
import type { Result } from '../../../domain/result'
import type { Presentation } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'
import { NumberField } from '../gradient/NumberField'
import { formatNumber } from '../gradient/format'
import { sliderGestureProps } from '../sliderGesture'
import { usePresentationSlider } from './usePresentationSlider'

/** Flatenes navn i editoren, de samme i temaeditoren og egenskapspanelet. */
export const SURFACE_LEGENDS: Record<ThemeSurfaceGroup, string> = {
  card: 'Kortbakgrunn',
  cardTitle: 'Korttittelbakgrunn',
  titlePill: 'Tittelpiller',
  accent: 'Aksentformatering',
}

/** Hva «Standard» sier om arven: hva verdien følger, og hva et trykk gir tilbake. */
export interface InheritWording {
  following: string
  reset: string
}

const THEME_INHERIT: InheritWording = { following: 'Følger temaet', reset: 'Bruk temaets verdi' }

/** Hvordan en egenskap vises: navnet, enheten og tallet slik brukeren ser det. */
const PROPERTY_VIEW: Record<
  SurfaceProperty,
  { label: string; unit: string; max: number; shown: (value: number) => number; stored: (shown: number) => number }
> = {
  opacity: {
    label: 'Opasitet',
    unit: '%',
    max: SURFACE_OPACITY_RANGE.max * 100,
    shown: (value) => Math.round(value * 100),
    stored: (shown) => shown / 100,
  },
  blur: {
    label: 'Bakgrunnsuskarphet',
    unit: 'px',
    max: SURFACE_BLUR_RANGE.max,
    shown: (value) => Math.round(value),
    stored: (shown) => shown,
  },
  brightness: {
    label: 'Bakgrunnslysstyrke',
    unit: '%',
    max: SURFACE_BRIGHTNESS_RANGE.max * 100,
    shown: (value) => Math.round(value * 100),
    stored: (shown) => shown / 100,
  },
}

/** Én egenskap endret: et tall setter verdien, `null` gir arven tilbake. */
export type SurfaceEffectCommand = (
  presentation: Presentation,
  property: SurfaceProperty,
  value: number | null,
) => Result<Presentation>

export interface SurfaceEffectControlsProps {
  /** Flatens navn, som «Kortbakgrunn». */
  legend: string
  /** Effekten flaten tegnes med nå – arvet eller egen. */
  value: SurfaceEffect
  command: SurfaceEffectCommand
  /**
   * Hva kontrollene endrer, som en nøkkel – kortet og flaten, eller temaets
   * flate. En bevegelse er bundet til målet den begynte på.
   */
  target: string
  /**
   * Hvilke egenskaper som arves: kortets fra temaet i egenskapspanelet,
   * aksentformateringens fra tittelpillene i temaeditoren. Utelatt for en flate
   * som ikke arver fra noe.
   */
  inherited?: Record<SurfaceProperty, boolean>
  /** Hva den arver fra, i knappens forklaring. Standard er temaet. */
  inheritWording?: InheritWording
  /** Navnet endringene står under i angrehistorikken. */
  historyLabel: string
  testId: string
}

export function SurfaceEffectControls({
  legend,
  value,
  command,
  target,
  inherited,
  inheritWording = THEME_INHERIT,
  historyLabel,
  testId,
}: SurfaceEffectControlsProps) {
  return (
    <fieldset className="surface-effect" data-testid={testId}>
      <legend className="surface-effect__legend">{legend}</legend>
      {SURFACE_PROPERTIES.map((property) => (
        <SurfaceEffectSlider
          key={property}
          property={property}
          value={value[property]}
          inherited={inherited?.[property]}
          inheritWording={inheritWording}
          command={command}
          target={`${target}/${property}`}
          historyLabel={`${historyLabel}-${property}`}
          testId={`${testId}-${property}`}
        />
      ))}
    </fieldset>
  )
}

function SurfaceEffectSlider({
  property,
  value,
  inherited,
  inheritWording,
  command,
  target,
  historyLabel,
  testId,
}: {
  property: SurfaceProperty
  value: number
  inherited: boolean | undefined
  inheritWording: InheritWording
  command: SurfaceEffectCommand
  target: string
  historyLabel: string
  testId: string
}) {
  const id = useId()
  const view = PROPERTY_VIEW[property]
  const shown = view.shown(value)
  const set = (next: number) => (presentation: Presentation) =>
    command(presentation, property, view.stored(Math.min(view.max, Math.max(0, Math.round(next)))))
  const slider = usePresentationSlider<number>(historyLabel, (presentation, next) => set(next)(presentation), {
    value: shown,
    target,
  })
  const run = useEditorStore((state) => state.run)
  const filled = (shown / view.max) * 100
  const text = `${formatNumber(shown)} ${view.unit}`
  return (
    <div className="surface-effect__row">
      <div className="surface-effect__head">
        <label htmlFor={id} className="surface-effect__label">
          {view.label}
        </label>
        {inherited !== undefined && (
          <button
            type="button"
            className={inherited ? 'btn btn--sm btn--active surface-effect__inherit' : 'btn btn--sm surface-effect__inherit'}
            aria-pressed={inherited}
            title={inherited ? inheritWording.following : inheritWording.reset}
            onClick={() => {
              if (!inherited) run(historyLabel, (presentation) => command(presentation, property, null))
            }}
            data-testid={`${testId}-standard`}
          >
            Standard
          </button>
        )}
      </div>
      <input
        id={id}
        type="range"
        className="surface-effect__range"
        min={0}
        max={view.max}
        step={1}
        value={shown}
        style={{
          background: `linear-gradient(to right, var(--chrome-accent) ${filled}%, var(--chrome-swatch-edge) ${filled}%)`,
        }}
        aria-valuetext={inherited ? `${text}, standard` : text}
        onChange={(event) => slider.onAdjust(Number(event.target.value))}
        {...sliderGestureProps(slider)}
        data-testid={`${testId}-slider`}
      />
      <NumberField
        label={view.label}
        hideLabel
        value={shown}
        unit={view.unit}
        step={1}
        onCommit={(next) => run(historyLabel, set(next))}
        testId={`${testId}-number`}
      />
    </div>
  )
}
