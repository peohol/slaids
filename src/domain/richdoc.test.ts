/**
 * `textCharacters` finner tegnene i all tekst et dekk inneholder, uansett hvor
 * teksten står, så skrifttegnene den trenger kan lastes.
 */

import { describe, expect, it } from 'vitest'
import { createPresentation } from './presentation'
import { plainTextToDoc, textCharacters } from './richdoc'

describe('textCharacters', () => {
  it('samler ulike tegn fra tekstnoder hvor som helst, sortert og uten mellomrom', () => {
    const value = {
      title: plainTextToDoc('ba a'),
      nested: [{ deep: { doc: plainTextToDoc('ខ្មែរ\nb') } }],
      // Andre strenger enn tekstnoder (id-er, lenker) teller ikke.
      id: 'xyz',
    }
    expect(textCharacters(value)).toBe([...new Set('abខ្មែរ')].sort().join(''))
  })

  it('er tomt for ingenting og stabilt for et nytt dekk', () => {
    expect(textCharacters(null)).toBe('')
    const deck = createPresentation({ title: 'Ærlig' })
    expect(textCharacters(deck)).toContain('Æ')
    expect(textCharacters(deck)).toBe(textCharacters(structuredClone(deck)))
  })
})
