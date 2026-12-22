/** Navn satt sammen til en setning, i beskrivelser og varsler. */

export const quoted = (name: string): string => `«${name}»`

/** A, A og B, A, B og C, A, B, C og 2 til. */
export function joinNames(names: readonly string[]): string {
  const shown = names.length > 4 ? names.slice(0, 3) : names
  const rest = names.length - shown.length
  if (rest > 0) return `${shown.join(', ')} og ${rest} til`
  return shown.length <= 1 ? (shown[0] ?? '') : `${shown.slice(0, -1).join(', ')} og ${shown[shown.length - 1]}`
}
