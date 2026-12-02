/**
 * Et undermeny som holdes innenfor vinduet i bredden.
 *
 * En undermeny åpnes ved siden av sin meny: til høyre, eller til venstre når
 * det ikke er plass. På en smal skjerm er det plass på ingen av sidene, og
 * menyen ville stikke ut av vinduet – med fargeruter ingen kan nå. Da flyttes
 * den sidelengs til den er innenfor, selv om den da dekker litt av menyen den
 * kom fra. Loddrett holder menyen seg selv innenfor (Radix).
 */

import { useLayoutEffect, type RefObject } from 'react'

/**
 * Hvor langt en boks som begynner på `left` og er `width` bred, må flyttes
 * vannrett for å være innenfor et vindu `viewport` bredt, med `margin` til
 * kantene. Er den bredere enn det er plass til, begynner den ved venstre kant.
 */
export function horizontalNudge(left: number, width: number, viewport: number, margin: number): number {
  if (left < margin || width > viewport - 2 * margin) return margin - left
  const overflow = left + width - (viewport - margin)
  return overflow > 0 ? -overflow : 0
}

/**
 * Hold elementet i `ref` innenfor vinduet i bredden, hver gang det plasseres
 * på nytt (stilen til omslaget som plasserer det, endres) og når vinduet
 * endrer størrelse. Flyttingen er elementets egen `translate`, utenom
 * plasseringen, så den regnes fra der menyen ble satt.
 */
export function useInsideViewportX(ref: RefObject<HTMLElement | null>, margin: number): void {
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    let nudge = 0
    const place = () => {
      const box = element.getBoundingClientRect()
      if (box.width === 0) return
      const next = horizontalNudge(box.left - nudge, box.width, window.innerWidth, margin)
      if (Math.abs(next - nudge) < 0.5) return
      nudge = next
      element.style.translate = nudge === 0 ? '' : `${nudge}px 0`
    }
    place()
    const placed = new MutationObserver(place)
    if (element.parentElement) placed.observe(element.parentElement, { attributes: true, attributeFilter: ['style'] })
    window.addEventListener('resize', place)
    return () => {
      placed.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [ref, margin])
}
