/**
 * Lar de animerte mesh-gradientene i et element spilles av (§ 14.2, etappe 3):
 * den aktive sliden i presentasjonsmodus og scenen i editoren. Alt annet viser
 * stillbildet. Se `meshAnimator.ts`.
 *
 * Så lenge mesh-gradientene er sperret (`meshFillsEnabled`), kan ingen finnes,
 * og animatoren lages ikke: ingen observatør, ingen gjennomgang av siden.
 */

import { useEffect, type RefObject } from 'react'
import { meshFillsEnabled } from '../../domain/fill'
import { watchMeshAnimation } from './meshAnimator'

export function useMeshAnimation(ref: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    const scope = ref.current
    if (!enabled || !scope || !meshFillsEnabled()) return
    return watchMeshAnimation(scope)
  }, [ref, enabled])
}
