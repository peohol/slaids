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

import {
  SURFACE_PROPERTIES,
  SURFACE_STEPS,
  type SurfaceEffect,
  type SurfaceProperty,
  type ThemeSurfaceGroup,
} from '../../../domain/surfaceEffect'
import type { Result } from '../../../domain/result'
import type { Presentation } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'
import { RangeControl } from '../controls/RangeControl'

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

/** Et tall i dokumentet som prosent, og tilbake, uten flyttallsstøy (0.3 → 30 → 0.3). */
const percent = { shown: (value: number) => Number((value * 100).toFixed(4)), stored: (shown: number) => Number((shown / 100).toFixed(6)) }
const pixels = { shown: (value: number) => value, stored: (shown: number) => shown }

/**
 * Hvordan en egenskap vises: navnet, enheten og tallet slik brukeren ser det.
 * Trinnene er domenets (`SURFACE_STEPS`), så glidebryteren, tallfeltet og
 * kommandoen er enige om hva et nytt valg kan være (§ 15.6 D).
 */
const PROPERTY_VIEW: Record<
  SurfaceProperty,
  { label: string; unit: string; shown: (value: number) => number; stored: (shown: number) => number }
> = {
  opacity: { label: 'Opasitet', unit: '%', ...percent },
  blur: { label: 'Bakgrunnsuskarphet', unit: 'px', ...pixels },
  brightness: { label: 'Bakgrunnslysstyrke', unit: '%', ...percent },
}

/** Trinnene i visningens enhet. */
const SHOWN_STEPS: Record<SurfaceProperty, readonly number[]> = Object.fromEntries(
  SURFACE_PROPERTIES.map((property) => [property, SURFACE_STEPS[property].map(PROPERTY_VIEW[property].shown)]),
) as unknown as Record<SurfaceProperty, readonly number[]>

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
  const view = PROPERTY_VIEW[property]
  const run = useEditorStore((state) => state.run)
  return (
    <RangeControl
      label={view.label}
      value={view.shown(value)}
      unit={view.unit}
      steps={SHOWN_STEPS[property]}
      command={(presentation, shown) => command(presentation, property, view.stored(shown))}
      target={target}
      historyLabel={historyLabel}
      testId={testId}
      valueNote={inherited ? 'standard' : undefined}
      adornment={
        inherited !== undefined && (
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
        )
      }
    />
  )
}
