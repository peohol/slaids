// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FONT_OPTIONS, findFontById } from '../domain/fonts'
import {
  FONT_SAMPLE_TEXT,
  fontHasLatin,
  fontSampleState,
  fontSampleText,
  resetFontSamplesForTest,
  wantFontSample,
} from './fontSamples'

const CSS = "@font-face { src: url(https://fonts.gstatic.com/s/x.woff2) format('woff2'); }"

/** En FontFace som laster straks og gir seg selv tilbake. */
class LoadingFace {
  load() {
    return Promise.resolve(this)
  }
}

/** En font i katalogen etter Google-navnet. */
function font(family: string) {
  const found = FONT_OPTIONS.find((entry) => entry.webFont === family)
  if (!found) throw new Error(`${family} finnes ikke i katalogen`)
  return found
}

beforeEach(() => {
  vi.useFakeTimers()
  resetFontSamplesForTest()
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(CSS))))
  Object.defineProperty(document, 'fonts', { configurable: true, value: { add: vi.fn() } })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('fontSamples', () => {
  it('gir opp et eksempel med en fontfil som henger, og frigjør plassen i køen', async () => {
    // Fontfilen svarer aldri: bare tidsfristen kan avslutte lastingen.
    vi.stubGlobal(
      'FontFace',
      class {
        load() {
          return new Promise(() => {})
        }
      },
    )
    const fonts = ['roboto-slab', 'lora', 'merriweather', 'playfair-display', 'inter'].map((id) => findFontById(id)!)
    const text = 'Æ'
    for (const entry of fonts) wantFontSample(entry, text)

    await vi.advanceTimersByTimeAsync(0)
    expect(fonts.map((entry) => fontSampleState(entry, text))).toEqual(Array(5).fill('loading'))

    // Etter fristen er de fire første mislykket, og den femte har fått plassen.
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fonts.slice(0, 4).map((entry) => fontSampleState(entry, text))).toEqual(Array(4).fill('failed'))
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(5)

    await vi.advanceTimersByTimeAsync(10_000)
    expect(fontSampleState(fonts[4], text)).toBe('failed')
  })

  it('tar i bruk et eksempel som lastes i tide', async () => {
    vi.stubGlobal('FontFace', LoadingFace)
    const lora = findFontById('lora')!
    wantFontSample(lora, 'Æ')
    await vi.advanceTimersByTimeAsync(0)
    expect(fontSampleState(lora, 'Æ')).toBe('ready')
    expect(document.fonts.add).toHaveBeenCalledTimes(1)
  })

  it('ber ikke om navnet i en font som ikke kan tegne det', async () => {
    vi.stubGlobal('FontFace', LoadingFace)
    const chenla = font('Chenla')
    const text = fontSampleText(chenla)!
    wantFontSample(chenla, text)
    await vi.advanceTimersByTimeAsync(0)
    const url = String(vi.mocked(fetch).mock.calls[0][0])
    expect(new URL(url).searchParams.get('text')).toBe(text)
  })
})

describe('fontSampleText', () => {
  it('viser en font uten latinske bokstaver i dens eget skriftsystem, ikke på norsk', () => {
    const chenla = font('Chenla')
    expect(fontHasLatin(chenla)).toBe(false)
    expect(fontSampleText(chenla)).toMatch(/[ក-៿]/)
  })

  it('gir ingen prøvetekst for et skriftsystem uten eksempel, i stedet for en annen font', () => {
    expect(fontSampleText(font('Noto Sans Lycian'))).toBeNull()
  })

  it('viser latinske fonter på norsk, også når Google ikke oppgir tegnsett', () => {
    expect(fontSampleText(font('Inter'))).toBe(FONT_SAMPLE_TEXT)
    const playwrite = font('Playwrite NO')
    expect(playwrite.subsets).toEqual([])
    expect(fontSampleText(playwrite)).toBe(FONT_SAMPLE_TEXT)
  })
})
