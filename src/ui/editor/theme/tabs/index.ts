/** Hvilken komponent som tegner hver fane. Typen krever én per fane. */

import type { ComponentType } from 'react'
import type { ThemeTabId, ThemeTabProps } from '../themeTabs'
import { ColorsTab } from './ColorsTab'
import { EffectsTab } from './EffectsTab'
import { FontsTab } from './FontsTab'
import { LayoutTab } from './LayoutTab'
import { LogoTab } from './LogoTab'
import { TemplatesTab } from './TemplatesTab'

export const THEME_TAB_CONTENT: Record<ThemeTabId, ComponentType<ThemeTabProps>> = {
  templates: TemplatesTab,
  logo: LogoTab,
  layout: LayoutTab,
  fonts: FontsTab,
  colors: ColorsTab,
  effects: EffectsTab,
}
