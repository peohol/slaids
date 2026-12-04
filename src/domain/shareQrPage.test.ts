/**
 * Valget om en delt presentasjon slutter med QR-kodesiden.
 *
 * Ett valgfritt felt på dokumentet, der bare «av» lagres. Det som er verdt å
 * feste, er at standarden er «på», at en presentasjon som slås av og på igjen
 * er den samme som før, og at valget overlever en lagring og en innlesing.
 */

import { describe, expect, it } from 'vitest'
import { setShareQrPage } from './commands'
import { showsShareQrPage } from './pages'
import { createPresentation } from './presentation'
import { validatePresentation } from './schema'

describe('setShareQrPage', () => {
  it('viser QR-kodesiden som standard, uten at feltet finnes', () => {
    const deck = createPresentation({ title: 'Dekk' })
    expect(deck).not.toHaveProperty('shareQrPage')
    expect(showsShareQrPage(deck)).toBe(true)
  })

  it('skjuler og viser igjen, og etterlater ingen spor når den er tilbake på standard', () => {
    const deck = createPresentation({ title: 'Dekk' })
    const hidden = setShareQrPage(deck, false)
    expect(hidden.ok).toBe(true)
    if (!hidden.ok) return
    expect(hidden.value.shareQrPage).toBe(false)
    expect(showsShareQrPage(hidden.value)).toBe(false)

    const shown = setShareQrPage(hidden.value, true)
    expect(shown.ok).toBe(true)
    if (!shown.ok) return
    expect(shown.value).not.toHaveProperty('shareQrPage')
    expect(showsShareQrPage(shown.value)).toBe(true)
  })

  it('gir tilbake samme dokument når valget allerede gjelder', () => {
    const deck = createPresentation({ title: 'Dekk' })
    for (const [source, show] of [
      [deck, true],
      [{ ...deck, shareQrPage: false }, false],
    ] as const) {
      const result = setShareQrPage(source, show)
      expect(result.ok && result.value).toBe(source)
    }
  })

  it('overlever validering av et lagret dokument', () => {
    const hidden = setShareQrPage(createPresentation({ title: 'Dekk' }), false)
    if (!hidden.ok) throw new Error('kunne ikke skjule')
    const read = validatePresentation(JSON.parse(JSON.stringify(hidden.value)))
    expect(read.ok).toBe(true)
    expect(read.value?.shareQrPage).toBe(false)
  })
})
