/**
 * Skyggens regler (§ 15.6 C): én avledning fra temaets verdier til CSS, felles
 * grenser og validering for alle innganger, og reparasjon av lagrede temaer.
 */

import { describe, expect, it } from 'vitest'
import {
  applyBoxShadowPatch,
  BOX_SHADOW_NUMBERS,
  BOX_SHADOW_RANGES,
  boxShadowCss,
  boxShadowOrDefault,
  stepScaledShadow,
  boxShadowRefusal,
  DEFAULT_BOX_SHADOW,
  type BoxShadow,
} from './boxShadow'
import { defaultTheme } from './presentation'
import { cardShadow, geometryForTheme } from './metrics'

const shadow = (patch: Partial<BoxShadow> = {}): BoxShadow => ({ ...DEFAULT_BOX_SHADOW, ...patch })

describe('boxShadowCss', () => {
  it('gir nøyaktig den gamle skyggen for standardverdiene', () => {
    // Den gamle konstanten var '…, 0 1px 3px rgba(0, 0, 0, 0.20)': samme farge i CSS.
    expect(boxShadowCss(DEFAULT_BOX_SHADOW)).toBe('0 5px 16px rgba(0, 0, 0, 0.28), 0 1px 3px rgba(0, 0, 0, 0.2)')
  })

  it('følger hver egenskap i hovedlaget, med forskyvning begge veier', () => {
    const css = boxShadowCss(shadow({ offsetX: -10, offsetY: -20, blur: 32, spread: 8, color: '#ff8000', opacity: 0.5 }))
    const [main, contact] = css.split(/,(?![^(]*\))/).map((layer) => layer.trim())
    expect(main).toBe('-10px -20px 32px 8px rgba(255, 128, 0, 0.5)')
    // Kontaktlaget er hovedskyggen i mindre målestokk, i samme retning og farge.
    expect(contact).toBe('-2px -4px 6px 1.6px rgba(255, 128, 0, 0.357)')
  })

  it('toner kontaktlaget inn med uskarpheten, så en skarp skygge får ett lag', () => {
    expect(boxShadowCss(shadow({ blur: 0, offsetX: 12, offsetY: 12 }))).toBe('12px 12px 0 rgba(0, 0, 0, 0.28)')
    const half = boxShadowCss(shadow({ blur: 8 }))
    expect(half).toContain('rgba(0, 0, 0, 0.1)')
    // Over standardradiusen blir kontaktlaget ikke sterkere.
    expect(boxShadowCss(shadow({ blur: 64 }))).toContain('rgba(0, 0, 0, 0.2)')
  })

  it('gir none når skyggen ikke synes', () => {
    expect(boxShadowCss(shadow({ opacity: 0 }))).toBe('none')
  })

  it('skrives ut uten flyttallsstøy', () => {
    for (const blur of [1, 3, 7, 13, 33, 63]) {
      expect(boxShadowCss(shadow({ blur, opacity: 0.29 }))).not.toMatch(/\d\.\d{4,}/)
    }
  })

  it('er det cardShadow tegner, og påvirker ikke geometrien', () => {
    const theme = { ...defaultTheme(), boxShadow: shadow({ blur: 64, spread: 32, offsetX: 64, offsetY: -64 }) }
    expect(cardShadow(theme)).toBe(boxShadowCss(theme.boxShadow))
    expect(cardShadow({ ...theme, boxShadows: false })).toBe('none')
    expect(geometryForTheme(theme)).toEqual(geometryForTheme(defaultTheme()))
  })
})

describe('grenser og validering', () => {
  it('godtar hele intervallet for hvert tall, og ikke et trinn utenfor', () => {
    for (const property of BOX_SHADOW_NUMBERS) {
      const { min, max } = BOX_SHADOW_RANGES[property]
      expect(boxShadowRefusal(shadow({ [property]: min }))).toBeNull()
      expect(boxShadowRefusal(shadow({ [property]: max }))).toBeNull()
      expect(boxShadowRefusal(shadow({ [property]: min - 0.01 }))).toContain(property)
      expect(boxShadowRefusal(shadow({ [property]: max + 0.01 }))).toContain(property)
      expect(boxShadowRefusal(shadow({ [property]: Number.NaN }))).toContain(property)
    }
  })

  it('krever en farge som #rrggbb eller #rgb', () => {
    expect(boxShadowRefusal(shadow({ color: '#abc' }))).toBeNull()
    expect(boxShadowRefusal(shadow({ color: 'black' }))).toContain('color')
    expect(boxShadowRefusal(null)).not.toBeNull()
  })

  it('legger en endring over den gjeldende skyggen og normaliserer fargen', () => {
    const patched = applyBoxShadowPatch(DEFAULT_BOX_SHADOW, { blur: 4, color: '#ABC' })
    expect(patched).toEqual({ ok: true, value: shadow({ blur: 4, color: '#aabbcc' }) })
  })

  it('avviser en ukjent egenskap og en verdi utenfor grensene, uten å endre noe', () => {
    expect(applyBoxShadowPatch(DEFAULT_BOX_SHADOW, { radius: 4 }).ok).toBe(false)
    expect(applyBoxShadowPatch(DEFAULT_BOX_SHADOW, { spread: 40 }).ok).toBe(false)
    expect(applyBoxShadowPatch(DEFAULT_BOX_SHADOW, { color: 3 }).ok).toBe(false)
    expect(applyBoxShadowPatch(DEFAULT_BOX_SHADOW, 'blur').ok).toBe(false)
    expect(DEFAULT_BOX_SHADOW).toEqual(shadow())
  })
})

describe('boxShadowOrDefault', () => {
  it('gir standardskyggen for et tema fra før skyggen kunne justeres, eller en ugyldig skygge', () => {
    for (const stored of [undefined, null, {}, { ...DEFAULT_BOX_SHADOW, blur: 'mye' }, { ...DEFAULT_BOX_SHADOW, blur: 999 }]) {
      expect(boxShadowOrDefault(stored)).toEqual(DEFAULT_BOX_SHADOW)
    }
  })

  it('beholder en gyldig skygge, med fargen normalisert og uten fremmede nøkler', () => {
    const stored = { ...shadow({ offsetX: -3, color: '#ABCDEF' }), extra: true }
    expect(boxShadowOrDefault(stored)).toEqual(shadow({ offsetX: -3, color: '#abcdef' }))
  })
})

describe('skyggen tonet av presentasjonstrinn', () => {
  it('ganger hver farges dekkevne med trinnets faktor, og er lik skyggen uten den', () => {
    const plain = boxShadowCss(DEFAULT_BOX_SHADOW)
    const scaled = stepScaledShadow(plain)
    const alphas = [...plain.matchAll(/rgba\([^)]*?,\s*([\d.]+)\)/g)].map((match) => match[1])
    expect(alphas.length).toBeGreaterThan(0)
    for (const alpha of alphas) expect(scaled).toContain(`calc(${alpha} * var(--slaids-step-shadow-opacity, 1))`)
    expect(scaled.replace(/calc\(([\d.]+) \* var\(--slaids-step-shadow-opacity, 1\)\)/g, '$1').replace(/\s+/g, '')).toBe(
      plain.replace(/\s+/g, ''),
    )
    expect(stepScaledShadow('none')).toBe('none')
  })
})
