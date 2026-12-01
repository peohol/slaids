/**
 * Hvor stor en boks faktisk er på skjermen, etter all skalering (§ 26.1, 1A.3).
 *
 * YouTube krever minst 200 × 200 CSS-piksler for en spiller, og Slaids bruker
 * samme grense for Vimeo, så kontrollene er brukbare. En videosone kan
 * være stor i logiske enheter og likevel liten på en telefon, fordi sliden
 * skaleres ned – så det er den tegnede størrelsen som måles, ikke den logiske.
 *
 * Brukes bare av flater som kan spille av. En statisk miniatyr måler ingenting.
 */

import { useLayoutEffect, useState, type RefObject } from 'react'

export interface VisibleSize {
  /** Tegnet bredde og høyde på skjermen, i CSS-piksler. */
  width: number
  height: number
  /**
   * Hvor mange av boksens egne enheter én skjermpiksel er: 4 når sliden rundt
   * er skalert ned til en firedel. Spilleren og knappene bruker den til å få
   * sin naturlige størrelse på skjermen, uansett skala.
   */
  unitsPerPixel: number
}

/** YouTubes minstekrav til avspillerens størrelse, i CSS-piksler – brukt for alle leverandører. */
export const MIN_PLAYER_CSS_PX = 200

export function holdsPlayer(size: VisibleSize | null): boolean {
  return size !== null && size.width >= MIN_PLAYER_CSS_PX && size.height >= MIN_PLAYER_CSS_PX
}

export function useVisibleSize(ref: RefObject<HTMLElement | null>): VisibleSize | null {
  const [size, setSize] = useState<VisibleSize | null>(null)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const update = (): void => {
      const rect = element.getBoundingClientRect()
      const unitsPerPixel = rect.width > 0 && element.offsetWidth > 0 ? element.offsetWidth / rect.width : 1
      setSize((current) =>
        current &&
        current.width === rect.width &&
        current.height === rect.height &&
        current.unitsPerPixel === unitsPerPixel
          ? current
          : { width: rect.width, height: rect.height, unitsPerPixel },
      )
    }
    update()
    // En endret skala flytter ikke boksens egne mål, så vinduet lyttes på også.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null
    observer?.observe(element)
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    /* En forelder som skalerer med `transform` utløser verken ResizeObserver
       eller et resize-varsel når skalaen settes etter første tegning. En rolig
       etterkontroll fanger det; den koster én måling i halvsekundet. */
    const timer = window.setInterval(update, 500)
    return () => {
      window.clearInterval(timer)
      observer?.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [ref])
  return size
}
