/** Fanen Logo: fil, størrelse og plassering på slides og inndelinger (§ 15.2). */

import { ThemeLogoSettings } from '../../ThemeLogoSettings'
import type { ThemeTabProps } from '../themeTabs'

export function LogoTab({ presentation }: ThemeTabProps) {
  return <ThemeLogoSettings presentation={presentation} />
}
