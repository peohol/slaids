// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findFontById } from '../domain/fonts'
import { fontSampleState, resetFontSamplesForTest, wantFontSample } from './fontSamples'

const CSS = "@font-face { src: url(https://fonts.gstatic.com/s/x.woff2) format('woff2'); }"

describe('fontSamples', () => {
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
    for (const font of fonts) wantFontSample(font, text)

    await vi.advanceTimersByTimeAsync(0)
    expect(fonts.map((font) => fontSampleState(font, text))).toEqual(Array(5).fill('loading'))

    // Etter fristen er de fire første mislykket, og den femte har fått plassen.
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fonts.slice(0, 4).map((font) => fontSampleState(font, text))).toEqual(Array(4).fill('failed'))
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(5)

    await vi.advanceTimersByTimeAsync(10_000)
    expect(fontSampleState(fonts[4], text)).toBe('failed')
  })

  it('tar i bruk et eksempel som lastes i tide', async () => {
    vi.stubGlobal(
      'FontFace',
      class {
        load() {
          return Promise.resolve(this)
        }
      },
    )
    const font = findFontById('lora')!
    wantFontSample(font, 'Æ')
    await vi.advanceTimersByTimeAsync(0)
    expect(fontSampleState(font, 'Æ')).toBe('ready')
    expect(document.fonts.add).toHaveBeenCalledTimes(1)
  })
})
