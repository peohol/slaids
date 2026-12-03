/**
 * Lar de animerte mesh-gradientene i et element spilles av (§ 14.2, etappe 3):
 * den aktive sliden i presentasjonsmodus og scenen i editoren. Alt annet viser
 * stillbildet. Se `meshAnimator.ts`.
 */

import { useEffect, type RefObject } from 'react'
import { watchMeshAnimation } from './meshAnimator'

export function useMeshAnimation(ref: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    const scope = ref.current
    if (!enabled || !scope) return
    return watchMeshAnimation(scope)
  }, [ref, enabled])
}
