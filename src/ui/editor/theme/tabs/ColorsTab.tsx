/** Fanen Farger: forsidens bakgrunn og aksent, som arves fram til første inndeling (§ 8.5). */

import { FrontColorsGroup } from '../groups/FrontColorsGroup'
import type { ThemeTabProps } from '../themeTabs'

export function ColorsTab(props: ThemeTabProps) {
  return <FrontColorsGroup {...props} />
}
