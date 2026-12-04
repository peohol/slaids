/**
 * Et skriftvalg som venter på at skriften lastes (`useFontCommit`), og når det
 * ikke lenger skal tas i bruk.
 *
 * Et valg hører til dekket og skriftene slik de var da det ble tatt. Det
 * forkastes når et nyere valg tas (også i en annen velger, etter et
 * fanebytte), når temaflaten lukkes eller et annet dekk åpnes, og når
 * skriftene er endret på annen måte mens det ventet – en tilbakestilling,
 * «Følger felles», angre. Et fanebytte alene forkaster det ikke.
 */

import type { ThemeFonts } from '../../domain/fonts'
import { useEditorStore } from '../../state/store'

let latest = 0

export interface FontChoice {
  /** Om valget fortsatt skal tas i bruk nå. */
  current: () => boolean
}

function sameFonts(a: ThemeFonts, b: ThemeFonts): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof ThemeFonts)[])
  return [...keys].every((key) => a[key] === b[key])
}

/** Begynn et skriftvalg mot dekket som er åpent nå; alle eldre valg forkastes. */
export function beginFontChoice(): FontChoice {
  const ticket = ++latest
  const deck = useEditorStore.getState().presentation
  const id = deck?.id
  const fonts = deck?.theme.fonts
  return {
    current: () => {
      const now = useEditorStore.getState().presentation
      return (
        ticket === latest &&
        now !== null &&
        now.id === id &&
        fonts !== undefined &&
        sameFonts(now.theme.fonts, fonts)
      )
    },
  }
}

/** Forkast alle valg som venter: temaflaten lukkes, eller et annet dekk åpnes. */
export function cancelFontChoices(): void {
  latest += 1
}
