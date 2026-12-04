/**
 * Utformingsfanens valg av hvordan et kort med tittel tegnes: tittel og
 * innhold i ett kort, tittelen som fane bak innholdet, eller som et eget kort
 * over det.
 *
 * Bildene er stiliserte kort i dekkets egne første farger – et bilde av ideen,
 * ikke en forminsket slide. Det ekte kortet tegnes av `ZoneContentFrame`, og det
 * ser personen på gjeldende slide og i eksempelskjermen.
 */

import { TITLED_CARD_STYLES, type TitledCardStyle } from '../../../../domain/constants'
import { fillCss, fillTextColor } from '../../../../domain/fill'
import { ThemeGroup } from '../ThemeGroup'
import { applyThemePatch, themeGroupReset } from '../themeChange'
import type { ThemeTabProps } from '../themeTabs'
import { LookChoices } from './LookChoices'

const LABELS: Record<TitledCardStyle, string> = {
  joined: 'Tittel og innhold i ett kort',
  tab: 'Tittel som fane bak innholdet',
  floating: 'Tittel som eget kort over innholdet',
}

export function TitledCardGroup({ presentation, shown }: ThemeTabProps) {
  const theme = presentation.theme
  const { backgroundColor: background, accentColor: accent } = shown.slides[0]
  return (
    <ThemeGroup
      id="titled-card"
      title="Kort med tittel"
      hint="Gjelder alle kort med tittel. Tekst som ikke lenger får plass, vises forminsket."
      {...themeGroupReset(theme, ['titledCardStyle'], 'theme-titled-card-reset')}
    >
      <LookChoices
        name="theme-titled-card"
        label="Kort med tittel"
        options={TITLED_CARD_STYLES}
        labels={LABELS}
        value={theme.titledCardStyle}
        testId="theme-titled-card"
        onChange={(look) => applyThemePatch('theme-titled-card', { titledCardStyle: look })}
        picture={(look) => (
          <span
            className="card-look"
            data-look={look}
            data-shadows={theme.boxShadows ? 'on' : 'off'}
            style={{ background: fillCss(background) }}
            aria-hidden="true"
          >
            <span className="card-look__card">
              <span
                className="card-look__header"
                style={{ background: fillCss(accent), color: fillTextColor(accent) }}
              />
              <span className="card-look__body" />
            </span>
          </span>
        )}
      />
    </ThemeGroup>
  )
}
