/**
 * Om skriftene kan tegne en tekst, som tilstand en komponent kan vise.
 *
 * Én regel for alt som viser tekst i webfonter – editoren, framvisningen og
 * eksemplene i temaflaten: skriftene er klare først når filene for *tegnene
 * som skal tegnes* er lastet (`ensureWebFonts`). Svaret gjelder stablene og
 * teksten sammen, så et nytt tegn i samme familie gjør tilstanden «pending»
 * til filen for det er der, og «failed» om den ikke kunne lastes.
 */

import { useEffect, useState } from 'react'
import { ensureWebFonts, webFontsReady } from './fonts'

export type WebFontState = 'ready' | 'pending' | 'failed'

export interface WebFontStatus {
  state: WebFontState
  /** Familiene som ikke kunne lastes, når `state` er «failed». */
  failed: string[]
}

/** Skilletegn som ikke kan stå i en fontstabel eller i teksten (uten mellomrom). */
const SEPARATOR = '\u0000'

export function useWebFonts(stacks: readonly string[], text = ''): WebFontStatus {
  const stackKey = stacks.join(SEPARATOR)
  const key = `${stackKey}${SEPARATOR}${SEPARATOR}${text}`
  const [settled, setSettled] = useState<{ key: string; failed: string[] } | null>(null)

  useEffect(() => {
    if (stackKey === '') return
    let cancelled = false
    void ensureWebFonts(stackKey.split(SEPARATOR), text).then(({ failed }) => {
      if (!cancelled) setSettled({ key, failed })
    })
    return () => {
      cancelled = true
    }
  }, [key, stackKey, text])

  // Utledet, ikke synkronisert: en ny tekst eller et nytt skriftvalg gjør det
  // forrige svaret irrelevant i samme render, uten en effekt som nullstiller det.
  if (settled?.key === key) return { state: settled.failed.length > 0 ? 'failed' : 'ready', failed: settled.failed }
  return { state: webFontsReady(stacks, text) ? 'ready' : 'pending', failed: [] }
}
