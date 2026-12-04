/** Fanen Skrift: fonter og skriftstørrelse. */

import { FontFamilyGroup, FontScaleGroup } from '../groups/FontGroups'
import type { ThemeTabProps } from '../themeTabs'

export function FontsTab(props: ThemeTabProps) {
  return (
    <>
      <FontFamilyGroup {...props} />
      <FontScaleGroup {...props} />
    </>
  )
}
