/**
 * Effektfanens skygger (§ 15.6 C): om kort, bilder, piller, miniapp-rammer og
 * øvrige bokser kaster skygge, og hvordan skyggen ser ut – uskarphet,
 * spredning, forskyvning begge veier, opasitet og farge.
 *
 * Bryteren skrur alle skygger av og på og beholder verdiene, så skyggen kommer
 * tilbake som den var. Mens skyggene er av, står kontrollene som de er, men kan
 * ikke endres. Eksemplet øverst tegner skyggen med den samme avledningen som
 * sliden (`cardShadow`), i slidens målestokk; gjeldende slide viser den også.
 *
 * Bare maling: skyggen flytter ingenting og skjuler ingenting, så endringene
 * går rett gjennom `setTheme` uten fit-avvisning.
 */

import type { CSSProperties } from 'react'
import { BOX_SHADOW_NUMBERS, BOX_SHADOW_RANGES, type BoxShadow, type BoxShadowNumber } from '../../../../domain/boxShadow'
import { setTheme } from '../../../../domain/commands'
import { HUMAN_EDIT } from '../../../../domain/commands/manualLayout'
import { CARD_RADIUS } from '../../../../domain/constants'
import { cardShadow } from '../../../../domain/metrics'
import type { Presentation } from '../../../../domain/types'
import { ColorSwatchButton } from '../../../components/ColorPicker'
import { RangeControl } from '../../../components/controls/RangeControl'
import { ThemeGroup } from '../ThemeGroup'
import { applyThemePatch, themeGroupReset } from '../themeChange'
import type { ThemeTabProps } from '../themeTabs'

/**
 * Hvordan et tall vises: navnet og enheten, og omregningen mellom det
 * dokumentet lagrer og det kontrollen viser. Opasiteten lagres 0–1 og vises i
 * prosent; målene er logiske slide-px begge steder.
 */
interface NumberView {
  label: string
  unit: string
  /** Fra lagret verdi til vist. */
  shown: (stored: number) => number
  /** Fra vist verdi til lagret. */
  stored: (shown: number) => number
}

const PX = { unit: 'px', shown: (value: number) => value, stored: (value: number) => value }
/** Prosent med to desimaler: en agents 0,285 vises som 28,5 % og ikke avrundet bort. */
const PERCENT = {
  unit: '%',
  shown: (value: number) => Math.round(value * 10000) / 100,
  stored: (value: number) => Math.round(value * 100) / 10000,
}

const NUMBER_VIEW: Record<BoxShadowNumber, NumberView> = {
  blur: { label: 'Uskarphet', ...PX },
  spread: { label: 'Spredning', ...PX },
  offsetX: { label: 'Vannrett forskyvning', ...PX },
  offsetY: { label: 'Loddrett forskyvning', ...PX },
  opacity: { label: 'Opasitet', ...PERCENT },
}

/** Skyggen med én egenskap endret, som én person-endring av temaet. */
function withShadow(presentation: Presentation, patch: Partial<BoxShadow>) {
  return setTheme(presentation, { boxShadow: { ...presentation.theme.boxShadow, ...patch } }, HUMAN_EDIT)
}

/**
 * Eksemplets målestokk: et utsnitt av en slide i logiske px (se CSS-en),
 * tegnet i halv størrelse – omtrent slik en slide står i editoren – så skyggen
 * har samme forhold til kortet som på sliden.
 */
const SAMPLE_SCALE = 0.5

export function ShadowGroup({ presentation, shown }: ThemeTabProps) {
  // Kontrollene viser det som tegnes – utkastet mens noe dras, opprinnelig tema
  // mens «Vis opprinnelig» er inne – og endringene regnes fra det lagrede.
  const theme = shown.theme
  const shadow = theme.boxShadow
  const off = !theme.boxShadows

  return (
    <ThemeGroup
      id="shadows"
      title="Skygger"
      wide
      hint="Skygge under kort, bilder, piller og miniapper. Målene følger sliden, og skyggen flytter aldri noe."
      {...themeGroupReset(presentation.theme, ['boxShadows', 'boxShadow'], 'theme-shadows-reset')}
    >
      <div className="theme-shadow__top">
        <div
          className="theme-shadow__sample"
          aria-hidden="true"
          style={{ '--theme-shadow-sample-scale': SAMPLE_SCALE } as CSSProperties}
          data-testid="theme-shadow-sample"
        >
          <div className="theme-shadow__sample-stage">
            <div
              className="theme-shadow__sample-card"
              style={{ borderRadius: CARD_RADIUS, boxShadow: cardShadow(theme) }}
            />
          </div>
        </div>
        <div className="theme-switch-row theme-shadow__switch">
          <label htmlFor="theme-shadows">Vis skygger</label>
          <button
            id="theme-shadows"
            type="button"
            role="switch"
            aria-checked={theme.boxShadows}
            className="switch"
            data-testid="theme-shadows"
            onClick={() => applyThemePatch('theme-shadows', { boxShadows: !presentation.theme.boxShadows })}
          >
            <span className="switch__thumb" />
          </button>
        </div>
      </div>
      <div className="theme-shadow__grid">
        {BOX_SHADOW_NUMBERS.map((property) => {
          const view = NUMBER_VIEW[property]
          const range = BOX_SHADOW_RANGES[property]
          return (
            <RangeControl
              key={property}
              label={view.label}
              unit={view.unit}
              value={view.shown(shadow[property])}
              min={view.shown(range.min)}
              max={view.shown(range.max)}
              step={view.shown(range.step)}
              disabled={off}
              command={(current, value) => withShadow(current, { [property]: view.stored(value) })}
              target={`theme/shadow/${property}`}
              historyLabel={`theme-shadow-${property}`}
              testId={`theme-shadow-${property}`}
            />
          )
        })}
        <div className="theme-shadow__color-row" data-disabled={off || undefined}>
          <span className="range-control__label">
            Farge
          </span>
          {off ? (
            <span
              className="theme-shadow__color"
              style={{ background: shadow.color }}
              role="img"
              aria-label={`Skyggefarge ${shadow.color}, skyggene er av`}
              data-testid="theme-shadow-color"
              data-color={shadow.color}
            />
          ) : (
            <ColorSwatchButton
              className="theme-shadow__color"
              value={shadow.color}
              label="Skyggefarge"
              testId="theme-shadow-color"
              onChange={(color) =>
                applyThemePatch('theme-shadow-color', { boxShadow: { ...presentation.theme.boxShadow, color } })
              }
            />
          )}
        </div>
      </div>
    </ThemeGroup>
  )
}
