/**
 * Effektfanens skygger: om kort, bilder, inndelingspiller og miniapp-rammer
 * kaster skygge. Bare maling – flytter ingenting og skjuler ingenting.
 */

import { ThemeGroup } from '../ThemeGroup'
import { applyThemePatch, themeGroupReset } from '../themeChange'
import type { ThemeTabProps } from '../themeTabs'

export function ShadowGroup({ presentation }: ThemeTabProps) {
  const theme = presentation.theme
  return (
    <ThemeGroup
      id="shadows"
      title="Skygger"
      hint="Skygge under kort, bilder og andre bokser på slidene."
      {...themeGroupReset(theme, ['boxShadows'], 'theme-shadows-reset')}
    >
      <div className="theme-switch-row">
        <label htmlFor="theme-shadows">Vis skygger</label>
        <button
          id="theme-shadows"
          type="button"
          role="switch"
          aria-checked={theme.boxShadows}
          className="switch"
          data-testid="theme-shadows"
          onClick={() => applyThemePatch('theme-shadows', { boxShadows: !theme.boxShadows })}
        >
          <span className="switch__thumb" />
        </button>
      </div>
    </ThemeGroup>
  )
}
