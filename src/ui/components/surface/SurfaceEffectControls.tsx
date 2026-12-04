/**
 * Bakgrunnseffektene for én flate (§ 14.3, § 14.4, § 15.6 D): «Opasitet» i
 * prosent, «Uskarphet» i px og «Lysstyrke» i prosent (100 % er nøytral), hver
 * som en felles kompakt kontroll (`RangeControl`) med de samme trinnene som
 * kommandoene godtar (`SURFACE_STEPS`). Felles for temaflatens effektgruppe og
 * egenskapspanelet.
 *
 * Et drag vises straks på sliden, tegnet av den samme rendreren, og blir ett
 * angresteg når det slippes; Escape legger det tilbake. En eldre verdi utenfor
 * trinnene vises som den er, merket «Eldre verdi», til noen endrer den.
 *
 * En flate som kan følge noe – en gruppe i temaet fellesverdien, et kort
 * temaet – har en koblingsknapp per egenskap (`LinkToggle`). Koblet er
 * kontrollen avslått og viser verdien den følger; et trykk frikobler på
 * nøyaktig den verdien, så ingenting endrer seg før man drar. Et nytt trykk
 * kobler igjen og tar over det den følger.
 */

import {
  SURFACE_PROPERTIES,
  SURFACE_STEPS,
  type SurfaceEffect,
  type SurfaceKind,
  type SurfaceProperty,
  type ThemeSurfaceGroup,
} from '../../../domain/surfaceEffect'
import type { Result } from '../../../domain/result'
import type { Presentation } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'
import { LinkToggle } from '../controls/LinkToggle'
import { RangeControl } from '../controls/RangeControl'

/** Flatenes navn i editoren, de samme i temaflaten og egenskapspanelet. */
export const SURFACE_LEGENDS: Record<ThemeSurfaceGroup | SurfaceKind, string> = {
  card: 'Kortbakgrunn',
  cardTitle: 'Korttittelbakgrunn',
  titlePill: 'Tittelpiller',
  accent: 'Aksentformatering',
}

/** En lagret verdi i visningens enhet, uten flyttallsstøy (0,3 → 30, ikke 30,000000000000004). */
const percent = (value: number) => Math.round(value * 1000) / 10

/** Hvordan en egenskap vises: navnet, enheten og tallet slik brukeren ser det. */
const PROPERTY_VIEW: Record<
  SurfaceProperty,
  { label: string; unit: string; shown: (stored: number) => number; stored: (shown: number) => number }
> = {
  opacity: { label: 'Opasitet', unit: '%', shown: percent, stored: (shown) => shown / 100 },
  blur: { label: 'Uskarphet', unit: 'px', shown: (stored) => stored, stored: (shown) => shown },
  brightness: { label: 'Lysstyrke', unit: '%', shown: percent, stored: (shown) => shown / 100 },
}

/** Trinnene i visningens enhet, regnet én gang. */
const SHOWN_STEPS: Record<SurfaceProperty, readonly number[]> = {
  opacity: SURFACE_STEPS.opacity.map(PROPERTY_VIEW.opacity.shown),
  blur: SURFACE_STEPS.blur.map(PROPERTY_VIEW.blur.shown),
  brightness: SURFACE_STEPS.brightness.map(PROPERTY_VIEW.brightness.shown),
}

/** Én egenskap endret: et tall setter (og frikobler) verdien, `null` kobler den igjen. */
export type SurfaceEffectCommand = (
  presentation: Presentation,
  property: SurfaceProperty,
  value: number | null,
) => Result<Presentation>

/** Koblingen for en flate som kan følge noe. */
export interface SurfaceLink {
  /** Hvilke egenskaper som følger nå. */
  linked: Record<SurfaceProperty, boolean>
  /** Hva de følger, slik knappen sier det: «fellesverdien», «temaet». */
  source: string
  /**
   * Effekten flaten tegnes med i dokumentet kommandoen kjører på – den
   * frikoblingen starter på, så et trykk aldri endrer utseendet.
   */
  effectOf: (presentation: Presentation) => SurfaceEffect
}

export interface SurfaceEffectControlsProps {
  /** Flatens navn, som «Kortbakgrunn». */
  legend: string
  /** Vis navnet som overskrift over kontrollene; utelatt der det står i en rad- eller gruppeoverskrift. */
  showLegend?: boolean
  /** Effekten flaten tegnes med nå – fulgt eller egen. */
  value: SurfaceEffect
  command: SurfaceEffectCommand
  /** Utelatt for en flate som ikke følger noe (fellesverdien selv). */
  link?: SurfaceLink
  /**
   * Hva kontrollene endrer, som en nøkkel – kortet og flaten, eller temaets
   * gruppe. En bevegelse er bundet til målet den begynte på.
   */
  target: string
  /** Navnet endringene står under i angrehistorikken. */
  historyLabel: string
  testId: string
}

export function SurfaceEffectControls({
  legend,
  showLegend = true,
  value,
  command,
  link,
  target,
  historyLabel,
  testId,
}: SurfaceEffectControlsProps) {
  const run = useEditorStore((state) => state.run)
  return (
    <div className="surface-effect" role="group" aria-label={legend} data-testid={testId}>
      {showLegend && (
        <div className="surface-effect__legend" aria-hidden="true">
          {legend}
        </div>
      )}
      {SURFACE_PROPERTIES.map((property) => {
        const view = PROPERTY_VIEW[property]
        const linked = link?.linked[property] ?? false
        const label = `${historyLabel}-${property}`
        const subject = `${view.label} for ${legend.toLowerCase()}`
        return (
          <RangeControl
            key={property}
            label={view.label}
            value={view.shown(value[property])}
            unit={view.unit}
            steps={SHOWN_STEPS[property]}
            disabled={linked}
            valueNote={linked ? `følger ${link?.source}` : undefined}
            command={(presentation, shown) => command(presentation, property, view.stored(shown))}
            target={`${target}/${property}`}
            historyLabel={label}
            testId={`${testId}-${property}`}
            adornment={
              link && (
                <LinkToggle
                  linked={linked}
                  source={link.source}
                  subject={subject}
                  onToggle={() =>
                    run(label, (presentation) =>
                      command(presentation, property, linked ? link.effectOf(presentation)[property] : null),
                    )
                  }
                  testId={`${testId}-${property}-link`}
                />
              )
            }
          />
        )
      })}
    </div>
  )
}
