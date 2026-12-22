import { describe, expect, it } from 'vitest'
import { easingCss, easingProgress, trackEasingCss, trackProgress } from './easing'
import type { KeyframeEasing } from './types'

/** Fremdriften i Chromium 159 med de samme CSS-verdiene, målt med Web Animations 22.12.2026. */
const TIMES = [0.1, 0.25, 0.5, 0.75, 0.9]
const MEASURED: Record<KeyframeEasing, { css: string; progress: number[] }> = {
  linear: { css: 'linear', progress: TIMES },
  'ease-in': { css: 'cubic-bezier(0.42, 0, 1, 1)', progress: [0.01703, 0.09346, 0.31536, 0.62186, 0.83943] },
  'ease-out': { css: 'cubic-bezier(0, 0, 0.58, 1)', progress: [0.16057, 0.37814, 0.68464, 0.90654, 0.98297] },
  'ease-in-out': { css: 'cubic-bezier(0.42, 0, 0.58, 1)', progress: [0.01972, 0.12916, 0.5, 0.87084, 0.98028] },
  spring: { css: 'cubic-bezier(0.34, 1.56, 0.64, 1)', progress: [0.40393, 0.81629, 1.0874, 1.05965, 1.01262] },
}
const EASINGS = Object.keys(MEASURED) as KeyframeEasing[]
const SAMPLES = Array.from({ length: 1001 }, (_, i) => i / 1000)

describe('hastighetsforløpene', () => {
  it.each(EASINGS)('%s gir samme fremdrift i koden som i nettleseren', (easing) => {
    expect(easingCss(easing)).toBe(MEASURED[easing].css)
    TIMES.forEach((time, i) => expect(easingProgress(easing, time)).toBeCloseTo(MEASURED[easing].progress[i], 4))
  })

  it.each(EASINGS)('%s begynner i 0, ender i 1 og holder seg der utenfor varigheten', (easing) => {
    expect([-1, 0, 1, 2].map((time) => easingProgress(easing, time))).toEqual([0, 0, 1, 1])
  })

  it('går aldri baklengs eller over målet, bortsett fra sprett', () => {
    for (const easing of EASINGS.filter((each) => each !== 'spring')) {
      const values = SAMPLES.map((time) => easingProgress(easing, time))
      expect(values.every((value, i) => value <= 1 && (i === 0 || value >= values[i - 1]))).toBe(true)
    }
  })

  it('lar sprett gå omtrent 10 % over målet én gang, og aldri under det etterpå', () => {
    const values = SAMPLES.map((time) => easingProgress('spring', time))
    const peak = Math.max(...values)
    expect(peak).toBeGreaterThan(1.08)
    expect(peak).toBeLessThan(1.12)
    const top = values.indexOf(peak)
    expect(values.slice(0, top + 1).every((value, i, all) => i === 0 || value >= all[i - 1])).toBe(true)
    expect(values.slice(top).every((value, i, all) => value >= 1 && (i === 0 || value <= all[i - 1]))).toBe(true)
  })
})

describe('forløpet i et spor', () => {
  const panel = { property: 'panel', easing: 'spring' } as const

  it('speiler spretten for et tittelpanel og en justering, så de aldri går forbi endestillingen', () => {
    // Målt for sprett over: 1,0874, 1,05965 og 1,01262, speilet om 1.
    const expected = [0.40393, 0.81629, 0.9126, 0.94035, 0.98738]
    TIMES.forEach((time, i) => expect(trackProgress(panel, time, true)).toBeCloseTo(expected[i], 4))
    expect(SAMPLES.every((time) => trackProgress(panel, time, true) <= 1)).toBe(true)
    expect([trackProgress(panel, 0, true), trackProgress(panel, 1, true)]).toEqual([0, 1])
    const align = { property: 'align', easing: 'spring' } as const
    TIMES.forEach((time, i) => expect(trackProgress(align, time, true)).toBeCloseTo(expected[i], 4))
  })

  it('skriver den speilede kurven som rette stykker som følger den tett', () => {
    const css = trackEasingCss(panel, true)
    const stops = css.slice('linear('.length, -1).split(', ').map(Number)
    expect(css.startsWith('linear(')).toBe(true)
    expect([stops[0], stops.at(-1), Math.max(...stops)]).toEqual([0, 1, 1])
    const between = (time: number): number => {
      const at = time * (stops.length - 1)
      const i = Math.min(stops.length - 2, Math.floor(at))
      return stops[i] + (stops[i + 1] - stops[i]) * (at - i)
    }
    for (const time of SAMPLES) expect(Math.abs(between(time) - trackProgress(panel, time, true))).toBeLessThan(0.01)
  })

  it('lander mykt i en nettleser som ikke kjenner linear()', () => {
    expect(trackEasingCss(panel, false)).toBe(MEASURED['ease-out'].css)
    expect(trackEasingCss({ property: 'y', easing: 'spring' }, false)).toBe(MEASURED.spring.css)
    // En avbrutt bevegelse regnes ut av den samme kurven som tegnes.
    TIMES.forEach((time, i) => expect(trackProgress(panel, time, false)).toBeCloseTo(MEASURED['ease-out'].progress[i], 4))
  })

  it('er ellers kurven selv', () => {
    expect(trackEasingCss({ property: 'y', easing: 'spring' }, true)).toBe(MEASURED.spring.css)
    expect(trackProgress({ property: 'y', easing: 'spring' }, 0.5, true)).toBeCloseTo(1.0874, 4)
    expect(trackEasingCss({ property: 'panel', easing: 'ease-out' }, true)).toBe(MEASURED['ease-out'].css)
  })
})
