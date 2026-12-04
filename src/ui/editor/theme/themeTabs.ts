/**
 * Temaarbeidsflatens seks faner (§ 15.6 A), i den rekkefølgen de står.
 *
 * Hver fane er en tynn fil i `tabs/` som bare setter sammen grupper; hver gruppe
 * (`groups/` og andre steder) eier sine egne kontroller. En ny innstilling er
 * derfor én ny gruppe og én linje i fanen den hører til – flaten selv vet ikke
 * hva fanene inneholder.
 */

import type { IconName } from '../../components/Icon'
import type { Presentation } from '../../../domain/types'

/** Det hver fane og hver gruppe får. */
export interface ThemeTabProps {
  /** Dokumentet slik det er lagret: det kommandoene regner fra og kontrollene viser. */
  presentation: Presentation
  /**
   * Dokumentet slik det tegnes: med et utkast mens en glidebryter dras, eller
   * opprinnelig tema mens «Vis opprinnelig» er trykket inn.
   */
  shown: Presentation
}

export const THEME_TAB_DEFINITIONS = [
  { id: 'templates', label: 'Maler', icon: 'template' },
  { id: 'logo', label: 'Logo', icon: 'image' },
  { id: 'layout', label: 'Utforming', icon: 'zones' },
  { id: 'fonts', label: 'Skrift', icon: 'text' },
  { id: 'colors', label: 'Farger', icon: 'palette' },
  { id: 'effects', label: 'Effekter', icon: 'effects' },
] as const satisfies readonly { id: string; label: string; icon: IconName }[]

export type ThemeTabId = (typeof THEME_TAB_DEFINITIONS)[number]['id']

export function isThemeTab(value: unknown): value is ThemeTabId {
  return THEME_TAB_DEFINITIONS.some((tab) => tab.id === value)
}
