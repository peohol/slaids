/**
 * Utformingsfanens valg av hvordan slidetittelen på vanlige slides tegnes:
 * som ren tekst eller i en tittelpille i inndelingens aksentfarge.
 *
 * Bildene er stiliserte slides i dekkets egne første farger; den ekte tittelen
 * tegnes av `SlideTitle`.
 */

import { SLIDE_TITLE_STYLES, type SlideTitleStyle } from '../../../../domain/constants'
import { fillCss, fillTextColor } from '../../../../domain/fill'
import { ThemeGroup } from '../ThemeGroup'
import { applyThemePatch, themeGroupReset } from '../themeChange'
import type { ThemeTabProps } from '../themeTabs'
import { LookChoices } from './LookChoices'

const LABELS: Record<SlideTitleStyle, string> = {
  text: 'Slidetittel som ren tekst',
  pill: 'Slidetittel i en tittelpille',
}

export function SlideTitleGroup({ presentation, shown }: ThemeTabProps) {
  const theme = presentation.theme
  const { backgroundColor: background, accentColor: accent } = shown.slides[0]
  return (
    <ThemeGroup
      id="slide-title"
      title="Slidetittel"
      hint="Gjelder titlene på alle vanlige slides. En tittelpille har aksentfargen og står der tittelen er justert."
      {...themeGroupReset(theme, ['slideTitleStyle'], 'theme-slide-title-reset')}
    >
      <LookChoices
        name="theme-slide-title"
        label="Slidetittel"
        options={SLIDE_TITLE_STYLES}
        labels={LABELS}
        value={theme.slideTitleStyle}
        testId="theme-slide-title"
        onChange={(look) => applyThemePatch('theme-slide-title', { slideTitleStyle: look })}
        picture={(look) => (
          <span
            className="title-look"
            data-look={look}
            data-shadows={theme.boxShadows ? 'on' : 'off'}
            style={{ background: fillCss(background) }}
            aria-hidden="true"
          >
            <span
              className="title-look__title"
              style={
                look === 'pill'
                  ? { background: fillCss(accent), color: fillTextColor(accent) }
                  : { color: fillTextColor(background) }
              }
            />
            <span className="title-look__body" />
          </span>
        )}
      />
    </ThemeGroup>
  )
}
