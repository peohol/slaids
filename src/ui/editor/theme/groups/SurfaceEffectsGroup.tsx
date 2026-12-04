/**
 * Effektfanens bakgrunnseffekter (§ 14.3, § 14.4): dekkevne, uskarphet og
 * lysstyrke for kortene, korttitlene, tittelpillene og aksentformateringen.
 *
 * Kort og korttitler som ikke har valgt noe selv, følger temaet; hver egenskap
 * i hver gruppe følger fellesverdien til den kobles fri (§ 15.6 D).
 */

import { setTheme } from '../../../../domain/commands'
import { HUMAN_EDIT } from '../../../../domain/commands/manualLayout'
import { ok } from '../../../../domain/result'
import {
  linkedSurfaceProperties,
  THEME_SURFACE_GROUPS,
  themeGroupEffect,
  withThemeSurfaceValue,
} from '../../../../domain/surfaceEffect'
import { SURFACE_LEGENDS, SurfaceEffectControls } from '../../../components/surface/SurfaceEffectControls'
import { ThemeGroup } from '../ThemeGroup'
import { themeGroupReset } from '../themeChange'
import type { ThemeTabProps } from '../themeTabs'

/** En koblet egenskap følger fellesverdien; «Standard» sier det. */
const SHARED_INHERIT = { following: 'Følger fellesverdien', reset: 'Bruk fellesverdien' }

export function SurfaceEffectsGroup({ presentation, shown }: ThemeTabProps) {
  const effects = shown.theme.cardEffects
  return (
    <ThemeGroup
      id="card-effects"
      title="Bakgrunnseffekter"
      wide
      hint="Bakgrunnen synes gjennom flaten; teksten er alltid skarp. Kort og korttitler som har valgt noe selv, beholder det."
      {...themeGroupReset(presentation.theme, ['cardEffects'], 'theme-card-effects-reset')}
    >
      <div className="theme-effects" data-testid="theme-card-effects">
        {THEME_SURFACE_GROUPS.map((group) => (
          <SurfaceEffectControls
            key={group}
            legend={SURFACE_LEGENDS[group]}
            value={themeGroupEffect(effects, group)}
            inherited={linkedSurfaceProperties(effects, group)}
            inheritWording={SHARED_INHERIT}
            command={(current, property, value) => {
              const next = withThemeSurfaceValue(current.theme.cardEffects, group, property, value)
              return next === current.theme.cardEffects
                ? ok(current)
                : setTheme(current, { cardEffects: next }, HUMAN_EDIT)
            }}
            target={`theme/${group}`}
            historyLabel={`theme-${group}-effect`}
            testId={`theme-${group}-effect`}
          />
        ))}
      </div>
    </ThemeGroup>
  )
}
