import { describe, expect, it } from 'vitest'
import type { Fill } from '../../../domain/fill'
import { normalizeGradient, type Gradient } from '../../../domain/gradient'
import { afterEdit, observed, originFor, originOf, type FillOrigin } from './fillOrigin'

function twoTone(from: string, to: string, angle = 90): Gradient {
  const result = normalizeGradient({
    type: 'linear',
    angle,
    stops: [
      { color: from, start: 0, end: 0 },
      { color: to, start: 100, end: 100 },
    ],
  })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

/** En kopi med samme verdi, slik dokumentet lagrer et fyll: et annet objekt. */
const copy = (gradient: Gradient): Gradient => structuredClone(gradient)

const a = twoTone('#000000', '#ffffff')
const b = twoTone('#ffffff', '#000000')

/** Velgeren sender `sent`, og dokumentet får det (som en kopi). Gir opphavet og fyllet slik det står. */
function edit(origin: FillOrigin | null, sent: Gradient): [FillOrigin | null, Fill] {
  const stored = copy(sent)
  return [observed(afterEdit(origin, sent), stored), stored]
}

describe('opphavet til et fyll i velgeren', () => {
  it('følger valget og endringer av fyll det har gitt, og et angre tilbake til et av dem', () => {
    const chosen = copy(a)
    let origin = observed(originOf('A', a, null), chosen)
    expect(originFor(origin)).toBe('A')
    const [edited, now] = edit(origin, twoTone('#000000', '#ffffff', 45))
    expect(originFor(edited)).toBe('A')
    expect(now).not.toBe(chosen)
    origin = edited
    // Angre legger tilbake nettopp det objektet som var der.
    origin = observed(origin, chosen)
    expect(originFor(origin)).toBe('A')
  })

  it('lik verdi er ikke opphav: B fra kontekstmenyen, snudd til det samme som A, er ikke fra A', () => {
    let origin = observed(originOf('A', a, null), copy(a))
    // B fra kontekstmenyen: et fyll velgeren ikke sendte.
    origin = observed(origin, copy(b))
    expect(originFor(origin)).toBeNull()
    // B snudd i editoren blir lik A, men er en endring av B.
    ;[origin] = edit(origin, copy(a))
    expect(originFor(origin)).toBeNull()
    // Og endringer av den igjen har heller ikke opphavet.
    ;[origin] = edit(origin, twoTone('#000000', '#ffffff', 45))
    expect(originFor(origin)).toBeNull()
  })

  it('to gradienter med samme definisjon: den andre fra kontekstmenyen har ikke den førstes opphav', () => {
    let origin = observed(originOf('A', a, null), copy(a))
    origin = observed(origin, copy(a))
    expect(originFor(origin)).toBeNull()
  })

  it('et valg av det fyllet som alt gjelder, gjør det til opphavet med en gang', () => {
    const now = copy(a)
    expect(originFor(originOf('A', a, now))).toBe('A')
    expect(originFor(originOf('A', a, copy(b)))).toBeNull()
  })

  it('har ikke noe opphav uten et valg fra biblioteket', () => {
    expect(afterEdit(null, a)).toBeNull()
    expect(observed(null, a)).toBeNull()
    expect(originFor(null)).toBeNull()
    expect(originFor(observed(originOf('A', a, null), null))).toBeNull()
  })
})
