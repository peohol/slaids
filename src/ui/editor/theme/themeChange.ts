/**
 * Hvordan en gruppe i temaarbeidsflaten endrer temaet – ett sted, så alle
 * gruppene gjør det likt.
 *
 * Alt i arbeidsflaten er en persons valg: tekst som ikke lenger får plass i
 * normal størrelse etter et nytt tema, tegnes mindre og merkes, i stedet for at
 * valget avvises (`HUMAN_EDIT`). Agentens `set_theme` måles fortsatt strengt.
 * Hver endring er ett vanlig, angrebart steg.
 *
 * Tilbakestilling per gruppe setter gruppens egne felter tilbake til det et nytt
 * dekk får (`defaultTheme`), også som ett angrebart steg – aldri til det temaet
 * var da flaten ble åpnet; det er «Vis opprinnelig» sin sak.
 */

import { setTheme } from '../../../domain/commands'
import { HUMAN_EDIT } from '../../../domain/commands/manualLayout'
import { defaultTheme } from '../../../domain/presentation'
import type { PresentationTheme } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'

/** Temafeltene en gruppe kan tilbakestille (logoen har sine egne kommandoer). */
export type ResettableThemeKey = Exclude<keyof PresentationTheme, 'logo'>

/** Endre temaet som én person-endring, med `label` som angresteg. */
export function applyThemePatch(label: string, patch: Partial<PresentationTheme>): boolean {
  return useEditorStore
    .getState()
    .run(label, (current) => setTheme(current, patch, HUMAN_EDIT))
}

/** Like verdier, også når objekter har nøklene i ulik rekkefølge. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  return keysA.every((key) =>
    sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  )
}

/** Standardverdiene for disse feltene, slik et nytt dekk får dem. */
export function themeDefaults(keys: readonly ResettableThemeKey[]): Partial<PresentationTheme> {
  const defaults = defaultTheme()
  return Object.fromEntries(keys.map((key) => [key, defaults[key]])) as Partial<PresentationTheme>
}

/** Står alle disse feltene allerede på standard? */
export function themeIsDefault(theme: PresentationTheme, keys: readonly ResettableThemeKey[]): boolean {
  const defaults = defaultTheme()
  return keys.every((key) => sameValue(theme[key], defaults[key]))
}

/**
 * Det en `ThemeGroup` trenger for å tilbakestille disse feltene: knappens
 * handling, og om den har noe å gjøre.
 */
export function themeGroupReset(
  theme: PresentationTheme,
  keys: readonly ResettableThemeKey[],
  label: string,
): { onReset: () => void; resetDisabled: boolean } {
  return {
    onReset: () => void applyThemePatch(label, themeDefaults(keys)),
    resetDisabled: themeIsDefault(theme, keys),
  }
}
