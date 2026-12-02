import { describe, expect, it } from 'vitest'
import { PALETTE, bestTextColor, contrastRatio, MIN_TEXT_CONTRAST } from './color'
import { CAPTION_TINT_OPACITY } from './constants'
import {
  gradientFillsEnabled,
  fillAttribute,
  fillBaseColor,
  fillContrast,
  fillCss,
  fillDividerColor,
  fillTextColor,
  fillTextShadow,
  isGradient,
  normalizeFill,
  parseFill,
  parseFillAttribute,
  sameFill,
  type Fill,
} from './fill'
import { gradientColorAt, gradientTextChoice, normalizeGradient, type Gradient, type GradientInput } from './gradient'
import { interactiveThemeTokens } from './interactiveStyle'
import { createTitledCard } from './content'
import { createPresentation, defaultTheme } from './presentation'
import { fillSchema, presentationSchema, richDocSchema, validateClipboardPayload } from './schema'
import type { RichDoc } from './types'

function gradient(input: Partial<GradientInput> & Pick<GradientInput, 'stops'>): Gradient {
  const result = normalizeGradient({ type: 'linear', ...input })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

const twoTone = gradient({
  angle: 90,
  stops: [
    { color: '#000000', start: 0, end: 20 },
    { color: '#ffffff', start: 40, end: 100 },
  ],
  midpoints: [25],
})

/** SVG-en i et fyll med egne proporsjoner, lest tilbake. */
function svgOf(css: string): string {
  const match = /^url\("data:image\/svg\+xml,([^"]+)"\)/.exec(css)
  if (!match) throw new Error(`Ikke et SVG-fyll: ${css}`)
  return decodeURIComponent(match[1])
}

describe('fillCss', () => {
  it('draws a solid colour exactly as it is stored, so nothing that exists changes', () => {
    for (const color of [...PALETTE.flat(), '#ABC', '#33475b', '#11223344']) expect(fillCss(color)).toBe(color)
  })

  it('gives a translucent solid colour the very mix a caption has always had', () => {
    expect(fillCss('#33475b', { opacity: CAPTION_TINT_OPACITY })).toBe(
      `color-mix(in srgb, #33475b ${Math.round(CAPTION_TINT_OPACITY * 100)}%, transparent)`,
    )
  })

  it('writes intervals as double positions, and a shifted midpoint as stops along its curve', () => {
    const css = fillCss(twoTone)
    expect(css.startsWith('linear-gradient(90deg, #000000 0% 20%, ')).toBe(true)
    expect(css.endsWith(', #ffffff 40% 100%)')).toBe(true)
    const stops = [...css.matchAll(/(#[0-9a-f]{6}) ([\d.]+)%(?! [\d.]+%)/g)].map((m) => ({
      color: m[1],
      position: Number(m[2]),
    }))
    expect(stops.length).toBeGreaterThan(23)
    // Hvert mellomstopp har fargen domenet gir i sin posisjon, og 50:50 står i midtpunktet.
    for (const stop of stops) {
      const expected = gradientColorAt(twoTone, stop.position)
      expect(Math.abs(parseInt(stop.color.slice(1, 3), 16) - expected.r)).toBeLessThanOrEqual(1)
    }
    expect(stops.find((stop) => stop.position === 25)?.color).toBe('#808080')
    // CSS og SVG tegner de samme mellomstoppene.
    const svg = svgOf(fillCss({ ...twoTone, aspectRatio: 2 }))
    const svgColors = [...svg.matchAll(/stop-color="([^"]+)"/g)].map((m) => m[1])
    expect(svgColors.slice(1, -1)).toEqual(stops.map((stop) => stop.color))

    const even = { ...twoTone, midpoints: [50] }
    expect(fillCss(even)).toBe('linear-gradient(90deg, #000000 0% 20%, #ffffff 40% 100%)')
    const sharp = gradient({ stops: [{ color: '#000', start: 0, end: 50 }, { color: '#fff', start: 50, end: 100 }] })
    expect(fillCss(sharp)).toBe('linear-gradient(180deg, #000000 0% 50%, #ffffff 50% 100%)')
  })

  it('sizes a radial gradient to the farthest corner in the object’s own proportions', () => {
    const radial = normalizeGradient({ type: 'radial', stops: [{ color: '#000' }, { color: '#fff' }], center: { x: 0, y: 0 } })
    expect(radial.ok && fillCss(radial.value)).toBe(
      'radial-gradient(141.4214% 141.4214% at 0% 0%, #000000 0%, #ffffff 100%)',
    )
  })

  it('makes a gradient translucent colour by colour', () => {
    expect(fillCss({ ...twoTone, midpoints: [50] }, { opacity: 0.3 })).toBe(
      'linear-gradient(90deg, rgba(0, 0, 0, 0.3) 0% 20%, rgba(255, 255, 255, 0.3) 40% 100%)',
    )
    const shifted = fillCss(twoTone, { opacity: 0.3 })
    expect(shifted).not.toMatch(/#[0-9a-f]{6}/)
    expect([...shifted.matchAll(/rgba\([^)]*, 0\.3\)/g)].length).toBeGreaterThan(23)
  })

  it('draws a surface of its own proportions as an image that covers the object', () => {
    const square = { ...twoTone, aspectRatio: 1 }
    const css = fillCss(square)
    expect(css).toMatch(/\) 50% 50% \/ cover no-repeat$/)
    const svg = svgOf(css)
    expect(svg).toContain('viewBox="0 0 1000 1000"')
    expect(svg).toContain('<linearGradient')

    const wide = fillCss({ ...twoTone, aspectRatio: 4 })
    expect(svgOf(wide)).toContain('viewBox="0 0 4000 1000"')
  })

  it('puts a radial centre on the same spot of the surface and of the object', () => {
    const radial = normalizeGradient({
      type: 'radial',
      stops: [{ color: '#000' }, { color: '#fff' }],
      center: { x: 20, y: 70 },
      aspectRatio: 1,
    })
    if (!radial.ok) throw new Error(radial.message)
    const css = fillCss(radial.value)
    expect(css).toMatch(/\) 20% 70% \/ cover no-repeat$/)
    expect(svgOf(css)).toContain('transform="translate(200 700)')
  })

  it('writes a shifted midpoint in SVG as stops on the same curve, across its own transition', () => {
    const svg = svgOf(fillCss({ ...twoTone, aspectRatio: 2 }))
    // Overgangens egen gradient går fra den førstes slutt (20 %) til den nestes start (40 %).
    const stops = [...svg.matchAll(/<stop offset="([^"]+)" stop-color="([^"]+)"\/>/g)].map((m) => ({
      offset: 20 + Number(m[1]) * 20,
      color: m[2],
    }))
    // Endefargene og mellomstopp langs kurven.
    expect(stops.length).toBeGreaterThan(2 + 23)
    // Samme farge som domenet gir i stoppets posisjon (posisjonen er avrundet i SVG-en).
    for (const stop of stops) {
      const expected = gradientColorAt(twoTone, stop.offset)
      expect(Math.abs(parseInt(stop.color.slice(1, 3), 16) - expected.r)).toBeLessThanOrEqual(1.5)
    }
    // Like store fargesteg: ingen to naboer langt fra hverandre i farge.
    for (let i = 1; i < stops.length; i++) {
      const jump = Math.abs(parseInt(stops[i].color.slice(1, 3), 16) - parseInt(stops[i - 1].color.slice(1, 3), 16))
      expect(jump).toBeLessThanOrEqual(Math.ceil(255 / 24))
    }
  })

  it('makes an SVG surface translucent as a whole', () => {
    expect(svgOf(fillCss({ ...twoTone, aspectRatio: 1 }, { opacity: 0.3 }))).toContain('<g opacity="0.3">')
  })
})

describe('text on a fill', () => {
  it('keeps the solid-colour rule exactly as it was', () => {
    for (let i = 0; i < 4096; i += 7) {
      const hex = `#${i.toString(16).padStart(3, '0')}`
      expect(fillTextColor(hex)).toBe(bestTextColor(hex))
      expect(fillContrast(hex).sufficient).toBe(contrastRatio(hex, bestTextColor(hex)) >= MIN_TEXT_CONTRAST)
    }
  })

  it('uses the gradient rule for a gradient, and derives the shadow and divider from it', () => {
    const dark = gradient({ stops: [{ color: '#102030' }, { color: '#304050' }] })
    expect(fillTextColor(dark)).toBe(gradientTextChoice(dark).text)
    expect(fillTextColor(dark)).toBe('#ffffff')
    expect(fillTextShadow(dark)).toBeDefined()
    expect(fillDividerColor(dark)).toBe('rgba(255,255,255,0.28)')
    expect(fillContrast(twoTone).sufficient).toBe(false)
  })
})

describe('reading and writing a fill', () => {
  it('accepts a string or a valid gradient, and nothing else', () => {
    expect(parseFill('#123456')).toBe('#123456')
    expect(parseFill(twoTone)).toBe(twoTone)
    for (const value of [null, undefined, '', 12, {}, { ...twoTone, stops: [] }, { ...twoTone, aspectRatio: undefined }])
      expect(parseFill(value)).toBeNull()
    expect(isGradient({ ...twoTone, stops: [null, null] })).toBe(false)
  })

  it('carries a gradient through an HTML attribute unchanged', () => {
    expect(parseFillAttribute(fillAttribute(twoTone), { allowGradients: true })).toEqual(twoTone)
    // Før gradientene er på, kan ikke innlimt HTML bære en gradient inn.
    expect(parseFillAttribute(fillAttribute(twoTone))).toBe(gradientFillsEnabled() ? twoTone : null)
    expect(parseFillAttribute(fillAttribute('#123456'))).toBe('#123456')
    expect(parseFillAttribute('{not json')).toBeNull()
    expect(parseFillAttribute(null)).toBeNull()
  })

  it('compares fills by what they are', () => {
    expect(sameFill(twoTone, structuredClone(twoTone))).toBe(true)
    expect(sameFill(twoTone, { ...twoTone, angle: 91 } as Gradient)).toBe(false)
    expect(sameFill('#000000', '#000000')).toBe(true)
    expect(sameFill('#000000', null)).toBe(false)
  })

  it('ignores key order, as a stored copy may come back with its keys reordered', () => {
    const reordered = JSON.parse(
      JSON.stringify(twoTone, Object.keys(twoTone).reverse().concat('color', 'start', 'end')),
    ) as Gradient
    const shuffled = Object.fromEntries(Object.entries(twoTone).reverse()) as unknown as Gradient
    expect(Object.keys(shuffled)).not.toEqual(Object.keys(twoTone))
    expect(sameFill(twoTone, shuffled)).toBe(true)
    expect(sameFill(twoTone, reordered)).toBe(true)
    expect(sameFill(twoTone, { ...shuffled, stops: [...twoTone.stops].reverse() })).toBe(false)
  })

  it('normalises a colour as before, and lets a gradient in only when gradients are on', () => {
    expect(normalizeFill('#ABC')).toEqual({ ok: true, value: '#aabbcc' })
    expect(normalizeFill('blå', 'Ugyldig farge.')).toMatchObject({ ok: false, error: { message: 'Ugyldig farge.' } })
    const loose = { type: 'linear', stops: [{ color: '#000' }, { color: '#fff' }] }
    expect(normalizeFill(loose).ok).toBe(gradientFillsEnabled())
    expect(normalizeFill(loose, undefined, { allowGradients: true })).toMatchObject({ ok: true, value: { type: 'linear' } })
    expect(
      normalizeFill({ type: 'linear', stops: [{ color: '#000' }] }, undefined, { allowGradients: true }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
  })

  it('stands for a gradient with one colour only where one colour is all that fits', () => {
    expect(fillBaseColor('#123456')).toBe('#123456')
    const grey = fillBaseColor(gradient({ stops: [{ color: '#000000' }, { color: '#ffffff' }] }))
    expect(grey).toBe('#808080')
  })
})

describe('schema', () => {
  it('knows a gradient, and keeps stored documents to hex colours until gradients are on everywhere', () => {
    expect(fillSchema.safeParse(twoTone).success).toBe(true)
    expect(fillSchema.safeParse({ ...twoTone, midpoints: [] }).success).toBe(false)
    expect(fillSchema.safeParse('#12345').success).toBe(true)

    const deck = createPresentation({ title: 'Gradienter' })
    expect(presentationSchema.safeParse(deck).success).toBe(true)
    const front = { ...deck.slides[0], backgroundColor: twoTone as Fill }
    const withGradient = { ...deck, slides: [front, ...deck.slides.slice(1)] }
    expect(presentationSchema.safeParse(withGradient).success).toBe(gradientFillsEnabled())
  })

  /** Et utklipp med ett kort hvis tekst er en overskrift med `color`. */
  function clipboardWithHeading(color: unknown) {
    const card = createTitledCard('Kort')
    const doc: RichDoc = {
      type: 'doc',
      content: [{ type: 'heading', attrs: { level: 1, color }, content: [{ type: 'text', text: 'Hei' }] }],
    }
    const content = { ...card, body: { ...card.body, subfields: [{ ...card.body.subfields[0], doc }] } }
    return { format: 'application/x-slaids-content', version: 1, content, assets: [] }
  }

  it('keeps a gradient out of a heading in a pasted or imported document until gradients are on', () => {
    expect(validateClipboardPayload(clipboardWithHeading(twoTone)).ok).toBe(gradientFillsEnabled())
    // Det som alltid har virket, virker fortsatt: en valgt farge, eller ingen.
    for (const color of ['#33475b', '#ABC', null]) expect(validateClipboardPayload(clipboardWithHeading(color)).ok).toBe(true)
    expect(validateClipboardPayload(clipboardWithHeading({ type: 'linear' })).ok).toBe(false)
    expect(validateClipboardPayload(clipboardWithHeading(12)).ok).toBe(false)

    // Den samme regelen gjelder hvert tekstfelt i et lagret eller importert dokument.
    const doc = (color: unknown) => clipboardWithHeading(color).content.body.subfields[0].doc
    expect(richDocSchema.safeParse(doc('#33475b')).success).toBe(true)
    expect(richDocSchema.safeParse(doc(twoTone)).success).toBe(gradientFillsEnabled())
  })
})

describe('miniapps', () => {
  it('get one representative colour for a gradient, never CSS they cannot use as a colour', () => {
    const tokens = interactiveThemeTokens({ theme: defaultTheme(), colors: { background: twoTone, accent: twoTone } })
    for (const name of ['--slaids-background', '--slaids-accent', '--slaids-accent-text', '--slaids-text']) {
      expect(tokens[name]).toMatch(/^#[0-9a-f]{6}$/)
    }
    expect(tokens['--slaids-background']).toBe(fillBaseColor(twoTone))
  })
})
