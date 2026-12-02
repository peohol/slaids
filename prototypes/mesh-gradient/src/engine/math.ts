/**
 * Små, rene hjelpefunksjoner som motoren deler.
 */

/**
 * Myk øvre grense: uendret opp til `knee` av grensen, deretter en glatt kurve
 * som nærmer seg grensen uten å nå den. Kontinuerlig deriverbar, så en verdi i
 * bevegelse aldri får et rykk når grensen slår inn.
 */
export function softLimit(value: number, limit: number, knee = 0.8): number {
  if (limit <= 0) return 0
  const x = value / limit
  if (x <= knee) return value
  return limit * (knee + (1 - knee) * Math.tanh((x - knee) / (1 - knee)))
}

/**
 * Et fortegnsavvik med hver sin myke grense oppover og nedover. Avviket 0 gir
 * alltid 0, og kurven har stigning 1 der, så små avvik slipper uendret gjennom.
 */
export function softOffset(offset: number, up: number, down: number, knee = 0.5): number {
  return offset >= 0 ? softLimit(offset, up, knee) : -softLimit(-offset, down, knee)
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}

/** Heltallsblanding (Chris Wellons' «lowbias32»): små endringer i inndata gir helt ulike utdata. */
export function mix32(x: number): number {
  x ^= x >>> 16
  x = Math.imul(x, 0x7feb352d)
  x ^= x >>> 15
  x = Math.imul(x, 0x846ca68b)
  x ^= x >>> 16
  return x >>> 0
}

/** Én 32-bits nøkkel fra et seed og en rekke heltall. */
export function hashInts(seed: number, ...values: number[]): number {
  let h = mix32(seed >>> 0)
  for (const v of values) h = mix32(h ^ mix32((v + 0x9e3779b9) >>> 0))
  return h
}

/** Deterministisk tallgenerator (mulberry32), jevnt fordelt i [0, 1). */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
