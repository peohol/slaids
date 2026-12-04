/** Fanen Effekter: skygger og bakgrunnseffekter. */

import { ShadowGroup } from '../groups/ShadowGroup'
import { SurfaceEffectsGroup } from '../groups/SurfaceEffectsGroup'
import type { ThemeTabProps } from '../themeTabs'

export function EffectsTab(props: ThemeTabProps) {
  return (
    <>
      <ShadowGroup {...props} />
      <SurfaceEffectsGroup {...props} />
    </>
  )
}
