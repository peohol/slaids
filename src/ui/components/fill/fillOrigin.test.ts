import { describe, expect, it } from 'vitest'
import { normalizeGradient, type Gradient } from '../../../domain/gradient'
import { afterEdit, originFor, originOf, type FillOrigin } from './fillOrigin'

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

const a = twoTone('#000000', '#ffffff')
const b = twoTone('#ff0000', '#0000ff')

describe('opphavet til et fyll i velgeren', () => {
  it('følger endringer av et fyll det selv har gitt, og kjenner igjen et angre tilbake', () => {
    let origin: FillOrigin | null = originOf('A', a)
    const edited = twoTone('#000000', '#ffffff', 45)
    origin = afterEdit(origin, a, edited)
    expect(originFor(origin, edited)).toBe('A')
    expect(originFor(origin, a)).toBe('A')
  })

  it('følger ikke et fyll som kom en annen vei, selv når det endres i den samme editoren', () => {
    // A velges i velgeren, B settes fra kontekstmenyen, og B endres i editoren.
    let origin: FillOrigin | null = originOf('A', a)
    expect(originFor(origin, b)).toBeNull()
    const edited = twoTone('#ff0000', '#0000ff', 45)
    origin = afterEdit(origin, b, edited)
    expect(originFor(origin, edited)).toBeNull()
    // Angres det helt tilbake til A, gjelder opphavet igjen.
    expect(originFor(origin, a)).toBe('A')
  })

  it('har ikke noe opphav uten et valg fra biblioteket', () => {
    expect(afterEdit(null, a, b)).toBeNull()
    expect(originFor(null, a)).toBeNull()
    expect(originFor(originOf('A', a), null)).toBeNull()
  })
})
