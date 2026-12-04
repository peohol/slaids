/**
 * Skalaen en kompakt glidebryter (`RangeControl`) går langs: jevne trinn fra
 * `min` til `max`, eller en fast liste med trinn som ikke er like store (som
 * uskarphetens 0, 1, 2, 4, 8, 16 og 32 px, § 15.6 D).
 *
 * Glidebryteren går alltid i hele posisjoner (0, 1, 2, …), så en liste med
 * ulike trinn får like lange steg på sporet. Tallfeltet og piltastene bruker
 * de samme trinnene. En verdi utenfor trinnene – en eldre verdi som skal
 * bevares til noen endrer den – vises på nærmeste posisjon og merkes
 * (`isOnScale`), men endres ikke før brukeren gjør noe.
 *
 * Rene funksjoner, uten React, så reglene kan testes for seg.
 */

export interface RangeScale {
  /** Antall posisjoner på sporet. */
  positions: number
  /** Posisjonen nærmest verdien. */
  positionOf: (value: number) => number
  /** Verdien i en posisjon. */
  valueAt: (position: number) => number
  /** Det nærmeste trinnet, innenfor skalaen. */
  snap: (value: number) => number
  /** Neste trinn i en retning; `large` går ti trinn. Fra en verdi mellom trinn går det til nærmeste trinn i den retningen. */
  step: (value: number, direction: 1 | -1, large: boolean) => number
  /** Om verdien er et av trinnene. */
  isOnScale: (value: number) => boolean
}

const EPSILON = 1e-9

/** En skala med en fast liste med trinn, i stigende rekkefølge. */
export function ladderScale(steps: readonly number[]): RangeScale {
  if (steps.length < 2) throw new Error('En skala trenger minst to trinn.')
  const last = steps.length - 1
  const positionOf = (value: number): number => {
    let best = 0
    for (let index = 1; index <= last; index += 1) {
      if (Math.abs(steps[index] - value) < Math.abs(steps[best] - value) - EPSILON) best = index
    }
    return best
  }
  const valueAt = (position: number) => steps[Math.min(last, Math.max(0, Math.round(position)))]
  return {
    positions: steps.length,
    positionOf,
    valueAt,
    snap: (value) => valueAt(positionOf(value)),
    step: (value, direction, large) => {
      const distance = large ? 10 : 1
      if (direction > 0) {
        const above = steps.findIndex((step) => step > value + EPSILON)
        return above < 0 ? steps[last] : valueAt(above + distance - 1)
      }
      let below = -1
      for (let index = last; index >= 0; index -= 1) {
        if (steps[index] < value - EPSILON) {
          below = index
          break
        }
      }
      return below < 0 ? steps[0] : valueAt(below - distance + 1)
    },
    isOnScale: (value) => steps.some((step) => Math.abs(step - value) < EPSILON),
  }
}

/** Jevne trinn fra `min` til `max`. Verdiene rundes til trinnets antall desimaler. */
export function linearScale(min: number, max: number, step: number): RangeScale {
  if (!(step > 0) || !(max > min)) throw new Error('En jevn skala trenger max > min og et positivt trinn.')
  const count = Math.round((max - min) / step)
  const decimals = Math.max(0, Math.ceil(-Math.log10(step) - EPSILON))
  const round = (value: number) => Number(value.toFixed(decimals))
  const valueAt = (position: number) => round(min + Math.min(count, Math.max(0, Math.round(position))) * step)
  const positionOf = (value: number) => Math.min(count, Math.max(0, Math.round((value - min) / step)))
  return {
    positions: count + 1,
    positionOf,
    valueAt,
    snap: (value) => valueAt(positionOf(value)),
    step: (value, direction, large) => {
      const exact = (value - min) / step
      const from = direction > 0 ? Math.floor(exact + EPSILON) : Math.ceil(exact - EPSILON)
      return valueAt(from + direction * (large ? 10 : 1))
    },
    isOnScale: (value) => {
      const exact = (value - min) / step
      return value >= min - EPSILON && value <= max + EPSILON && Math.abs(exact - Math.round(exact)) < 1e-6
    },
  }
}
