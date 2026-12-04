/**
 * Utformingsfanens valg av hvordan slidetittelen på vanlige slides tegnes:
 * som ren tekst, i en tittelpille i inndelingens aksentfarge, eller i en
 * kantforankret tittelpille (§ 15.6 E). Stilen er global og justeringen
 * lokal, så der en kantpille tegnes som vanlig pille (midtstilt tittel), sier
 * gruppen fra om det for sliden som vises.
 *
 * Bildene er stiliserte slides i dekkets egne første farger; den ekte tittelen
 * tegnes av `SlideTitle`.
 */

import { SLIDE_TITLE_STYLES, type SlideTitleStyle } from '../../../../domain/constants'
import { fillCss, fillTextColor } from '../../../../domain/fill'
import { titleAlign } from '../../../../domain/richdoc'
import { useEditorStore } from '../../../../state/store'
import { ThemeGroup } from '../ThemeGroup'
import { applyThemePatch, themeGroupReset } from '../themeChange'
import type { ThemeTabProps } from '../themeTabs'
import { LookChoices } from './LookChoices'

const LABELS: Record<SlideTitleStyle, string> = {
  text: 'Slidetittel som ren tekst',
  pill: 'Slidetittel i en tittelpille',
  'edge-pill': 'Slidetittel i en tittelpille som går ut til slidekanten',
}

const HINTS: Record<SlideTitleStyle, string> = {
  text: 'Gjelder titlene på alle vanlige slides.',
  pill: 'Gjelder titlene på alle vanlige slides. En tittelpille har aksentfargen og står der tittelen er justert.',
  'edge-pill':
    'Gjelder titlene på alle vanlige slides. Venstre- og høyrejusterte titler får pillen helt ut til slidekanten; midtstilte titler vises som vanlig pille.',
}

export function SlideTitleGroup({ presentation, shown }: ThemeTabProps) {
  const theme = presentation.theme
  const { backgroundColor: background, accentColor: accent } = shown.slides[0]
  const current = useEditorStore((state) =>
    presentation.slides.find((slide) => slide.id === state.currentSlideId),
  )
  const centred =
    theme.slideTitleStyle === 'edge-pill' && current?.kind === 'content' && current.title !== null
      ? titleAlign(current.title) === 'center'
      : false
  return (
    <ThemeGroup
      id="slide-title"
      title="Slidetittel"
      hint={
        centred
          ? `${HINTS[theme.slideTitleStyle]} Tittelen på denne sliden er midtstilt og vises derfor som vanlig pille.`
          : HINTS[theme.slideTitleStyle]
      }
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
                look !== 'text'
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
