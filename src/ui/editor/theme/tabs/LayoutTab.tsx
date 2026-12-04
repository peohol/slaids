/** Fanen Utforming: slidetittel, kort med tittel og luft. */

import { SlideTitleGroup } from '../groups/SlideTitleGroup'
import { SpacingGroup } from '../groups/SpacingGroup'
import { TitledCardGroup } from '../groups/TitledCardGroup'
import type { ThemeTabProps } from '../themeTabs'

export function LayoutTab(props: ThemeTabProps) {
  return (
    <>
      <SlideTitleGroup {...props} />
      <TitledCardGroup {...props} />
      <SpacingGroup {...props} />
    </>
  )
}
