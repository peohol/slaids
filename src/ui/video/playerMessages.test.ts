import { describe, expect, it } from 'vitest'
import { playerErrorMessage } from './playerMessages'

describe('feilmeldinger fra spilleren', () => {
  it('gir en egen norsk setning for hver kjent feilkode', () => {
    const messages = [2, 5, 100, 150, 153].map(playerErrorMessage)
    expect(new Set(messages).size).toBe(messages.length)
    expect(playerErrorMessage(101)).toBe(playerErrorMessage(150))
  })

  it('faller tilbake til en generell melding, og ber aldri om å endre nettleseren', () => {
    expect(playerErrorMessage(9999)).toBe('Videoen kunne ikke spilles av.')
    for (const code of [0, 2, 5, 100, 101, 150, 153, 9999]) {
      expect(playerErrorMessage(code)).not.toMatch(/innstilling|cookie|informasjonskapsel/i)
    }
  })
})
