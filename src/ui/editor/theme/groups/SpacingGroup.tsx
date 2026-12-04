/** Utformingsfanens Luft: én multiplikator på alle avstander i dekket. */

import { SPACING_PRESETS } from '../../../../domain/metrics'
import { ThemeGroup } from '../ThemeGroup'
import { applyThemePatch, themeGroupReset } from '../themeChange'
import type { ThemeTabProps } from '../themeTabs'
import { PresetButtons } from './PresetButtons'

export function SpacingGroup({ presentation }: ThemeTabProps) {
  const theme = presentation.theme
  return (
    <ThemeGroup
      id="spacing"
      title="Luft"
      hint="Mellomrommet mellom soner, polstringen i kort og avstanden mellom avsnitt under ett."
      {...themeGroupReset(theme, ['spacing'], 'theme-spacing-reset')}
    >
      <PresetButtons
        presets={SPACING_PRESETS}
        current={theme.spacing}
        testId="theme-spacing"
        label="Luft"
        onChoose={(value) => applyThemePatch('theme-spacing', { spacing: value })}
      />
    </ThemeGroup>
  )
}
