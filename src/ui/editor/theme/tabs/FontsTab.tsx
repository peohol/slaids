/** Fanen Skrift: skrifter, et eksempel på dem og skriftstørrelse. */

import { FontFamilyGroup, FontSampleGroup, FontScaleGroup } from '../groups/FontGroups'
import type { ThemeTabProps } from '../themeTabs'

export function FontsTab(props: ThemeTabProps) {
  return (
    <>
      <FontFamilyGroup {...props} />
      <FontSampleGroup {...props} />
      <FontScaleGroup {...props} />
    </>
  )
}
