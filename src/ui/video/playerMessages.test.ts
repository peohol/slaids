import { describe, expect, it } from 'vitest'
import { PLAYER_ERROR_REASONS, youtubeErrorReason } from '../../video/protocol'
import { playerErrorMessage, playerUnavailableMessage } from './playerMessages'

describe('feilmeldinger fra spilleren', () => {
  it('gir en egen norsk setning for hver kjent årsak, med leverandørens navn', () => {
    for (const provider of ['youtube', 'vimeo'] as const) {
      const messages = PLAYER_ERROR_REASONS.map((reason) => playerErrorMessage(reason, provider))
      expect(new Set(messages).size).toBe(messages.length)
    }
    expect(playerErrorMessage('embed-blocked', 'vimeo')).toContain('Åpne i Vimeo')
    expect(playerUnavailableMessage('vimeo')).toMatch(/^Vimeo-spilleren/)
  })

  it('YouTubes feilkoder gir de samme meldingene som før', () => {
    const message = (code: number) => playerErrorMessage(youtubeErrorReason(code), 'youtube')
    expect(message(101)).toBe(message(150))
    expect(message(150)).toContain('Prøv «Åpne i YouTube».')
    expect(message(100)).toBe('Videoen finnes ikke lenger, eller den er privat.')
    expect(message(153)).toBe('YouTube avviste avspillingen fordi den ikke fikk vite hvor videoen vises fra.')
    expect(message(2)).toBe('YouTube godtok ikke videoreferansen.')
  })

  it('faller tilbake til en generell melding, og ber aldri om å endre nettleseren', () => {
    expect(playerErrorMessage(youtubeErrorReason(9999), 'youtube')).toBe('Videoen kunne ikke spilles av.')
    for (const reason of PLAYER_ERROR_REASONS) {
      for (const provider of ['youtube', 'vimeo'] as const) {
        expect(playerErrorMessage(reason, provider)).not.toMatch(/innstilling|cookie|informasjonskapsel/i)
      }
    }
  })
})
