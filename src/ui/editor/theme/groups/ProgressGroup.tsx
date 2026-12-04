/**
 * Utformingsfanens fremdriftsindikator (§ 15.6 F): om ordinære sider viser
 * den lave stripen nederst som fylles fra første til siste side.
 *
 * Å slå den på gir hver slide en stripe mindre høyde. Det er en vanlig
 * temaendring: den måles mot hele dekket, og bare en sone som da ville blitt
 * mindre enn minstemålet stopper den (`guardThemeChange`).
 */

import { showsProgressIndicator } from '../../../../domain/metrics'
import { ThemeGroup } from '../ThemeGroup'
import { applyThemePatch, themeGroupReset } from '../themeChange'
import type { ThemeTabProps } from '../themeTabs'

export function ProgressGroup({ presentation }: ThemeTabProps) {
  const theme = presentation.theme
  const shown = showsProgressIndicator(theme)
  return (
    <ThemeGroup
      id="progress"
      title="Fremdriftsindikator"
      hint="En tynn stripe nederst på hver slide som viser hvor langt ut i presentasjonen du er. Referanseslides og QR-siden har den ikke og telles ikke med."
      {...themeGroupReset(theme, ['progressIndicator'], 'theme-progress-reset')}
    >
      <div className="theme-switch-row">
        <label htmlFor="theme-progress">Vis fremdriftsindikator</label>
        <button
          id="theme-progress"
          type="button"
          role="switch"
          aria-checked={shown}
          className="switch"
          data-testid="theme-progress"
          onClick={() => applyThemePatch('theme-progress', { progressIndicator: !shown })}
        >
          <span className="switch__thumb" />
        </button>
      </div>
    </ThemeGroup>
  )
}
