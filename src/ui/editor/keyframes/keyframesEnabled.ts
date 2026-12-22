/**
 * Bryteren for redigeringsflaten «Nøkkelbilder» mens den bygges (§ 24.2 L):
 * flaten vises bare når adressen har `?nokkelbilder`, og «Presentasjonstrinn»
 * står ellers som før. Avspilling og rendring følger dataene og spør aldri
 * bryteren. Den fjernes når nøkkelbildene erstatter trinnene (PR S).
 */

export const KEYFRAMES_PARAM = 'nokkelbilder'

export function keyframesEnabled(search: string = typeof window === 'undefined' ? '' : window.location.search): boolean {
  return new URLSearchParams(search).has(KEYFRAMES_PARAM)
}
