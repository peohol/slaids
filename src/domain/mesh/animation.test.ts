import { describe, expect, it, vi } from 'vitest'
import { advancePlayback, animatedFrame, clockAt, frameAt, frameToMesh, PLAYBACK_START, playbackClock, staticFrame, type MeshFrame } from './animation'
import { hueDelta, MAX_CHROMA } from './color'
import { boundaryIsExact, isGeometryValid } from './geometry'
import { createRandom } from './math'
import { channelNoise, effectiveFrequency } from './noise'
import { createDocument, createMesh, defaultAnimation, MAX_CHROMA_VARIATION, MAX_HUE_VARIATION, MAX_LIGHTNESS_VARIATION, type AnimationSettings, type MeshGradient } from './model'
import { listPresets } from './presets'
import { parseDocument, serializeDocument } from './serialize'
import { randomColorMesh, randomlyEditedMesh } from './testUtils'

// Egenskapstestene går gjennom tusenvis av bilder og redigeringer og tar et par
// sekunder alene; i hele testkjøringen deler de maskinen med de andre filene.
vi.setConfig({ testTimeout: 30_000 })

function settings(patch: { motion?: Partial<AnimationSettings['motion']>; color?: Partial<AnimationSettings['color']>; seed?: number; loop?: AnimationSettings['loop'] } = {}): AnimationSettings {
  const base = defaultAnimation(patch.seed ?? 1)
  return { ...base, motion: { ...base.motion, ...patch.motion }, color: { ...base.color, ...patch.color }, loop: patch.loop ?? base.loop }
}

const at = (mesh: MeshGradient, animation: AnimationSettings, t: number) => animatedFrame(mesh, animation, clockAt(animation, t))

describe('deterministisk animasjon', () => {
  it('gir nøyaktig samme bilde for samme definisjon, seed og tidspunkt – i hvilken som helst rekkefølge', () => {
    for (const preset of listPresets()) {
      const times = [0, 0.5, 7.25, 60, 3600.125]
      const forward = times.map((t) => frameAt(preset.document, t))
      const backward = [...times].reverse().map((t) => frameAt(structuredClone(preset.document), t)).reverse()
      expect(backward).toEqual(forward)
    }
  })

  it('gir et annet forløp med et annet seed', () => {
    const mesh = randomColorMesh(3, 3, 1)
    const a = at(mesh, settings({ seed: 1 }), 5)
    const b = at(mesh, settings({ seed: 2 }), 5)
    expect(a.positions).not.toEqual(b.positions)
    expect(a.colors).not.toEqual(b.colors)
  })

  it('er uavhengig av bildefrekvensen: tilstanden avhenger bare av tidspunktet', () => {
    const doc = listPresets()[2].document
    const direct = frameAt(doc, 10)
    // «Avspilling» i mange små steg gir samme bilde i tidspunkt 10 som et direkte oppslag.
    let last: MeshFrame | null = null
    for (let k = 0; k <= 600; k++) last = frameAt(doc, (k / 600) * 10)
    expect(last).toEqual(direct)
  })
})

describe('variasjonsparametrene', () => {
  const mesh = randomColorMesh(3, 3, 6)
  const base = staticFrame(mesh)

  it('null variasjon gir helt stabile posisjoner og farger', () => {
    const still = settings({ motion: { amplitudeX: 0, amplitudeY: 0 }, color: { hue: 0, chroma: 0, lightness: 0 } })
    for (const t of [0, 1.7, 99]) {
      const f = at(mesh, still, t)
      expect(f.positions).toEqual(base.positions)
      expect(f.colors).toEqual(base.colors)
    }
  })

  it('styrer hver egenskap for seg', () => {
    const onlyHue = settings({ motion: { amplitudeX: 0, amplitudeY: 0 }, color: { hue: 40, chroma: 0, lightness: 0 } })
    const onlyX = settings({ motion: { amplitudeX: 1, amplitudeY: 0 }, color: { hue: 0, chroma: 0, lightness: 0 } })
    for (const t of [2, 13, 77]) {
      const hue = at(mesh, onlyHue, t)
      hue.colors.forEach((c, i) => {
        expect(c.l).toBe(mesh.nodes[i].color.l)
        expect(c.c).toBe(mesh.nodes[i].color.c)
      })
      const x = at(mesh, onlyX, t)
      x.positions.forEach((p, i) => expect(p.y).toBe(mesh.nodes[i].position.y))
      expect(x.colors).toEqual(base.colors)
    }
  })

  it('holder en akse med variasjon 0 helt i ro, også når frastøtningen virker', () => {
    let repulsionActed = false
    for (let seed = 1; seed <= 6; seed++) {
      const deformed = randomlyEditedMesh(3, 3, seed, 10)
      for (const [axis, amplitudeX, amplitudeY] of [['y', 1, 0], ['x', 0, 1]] as const) {
        const motion = { amplitudeX, amplitudeY, correlation: 0, speed: 1 }
        const withRepulsion = settings({ seed, motion: { ...motion, repulsion: 1 } })
        const without = settings({ seed, motion: { ...motion, repulsion: 0 } })
        for (let t = 0; t < 200; t += 3.7) {
          const frame = at(deformed, withRepulsion, t)
          frame.positions.forEach((p, i) => expect(p[axis]).toBe(deformed.nodes[i].position[axis]))
          if (!repulsionActed) {
            const plain = at(deformed, without, t)
            repulsionActed = frame.positions.some((p, i) => p.x !== plain.positions[i].x || p.y !== plain.positions[i].y)
          }
        }
      }
    }
    // Testen har bare verdi hvis frastøtningen faktisk har slått inn.
    expect(repulsionActed).toBe(true)
  })

  it('holder avvikene innenfor valgt maksimum, og lyshet og fargestyrke innenfor gyldige verdier', () => {
    const wild = settings({ color: { hue: 30, chroma: 0.2, lightness: 0.5, speed: 3 } })
    for (let t = 0; t < 300; t += 0.77) {
      at(mesh, wild, t).colors.forEach((c, i) => {
        expect(Math.abs(hueDelta(mesh.nodes[i].color.h, c.h))).toBeLessThan(30)
        expect(c.l).toBeGreaterThanOrEqual(0)
        expect(c.l).toBeLessThanOrEqual(1)
        expect(c.c).toBeGreaterThanOrEqual(0)
      })
    }
  })

  it('tillater i praksis alle fargetoner ved største variasjon', () => {
    const full = settings({ color: { hue: 180, chroma: 0, lightness: 0, correlation: 0 } })
    const seen = new Set<number>()
    for (let t = 0; t < 2000; t += 1.3) seen.add(Math.floor(at(mesh, full, t).colors[4].h / 30))
    expect(seen.size).toBe(12)
  })

  it('låser fargen til ett punkt og bruker egne variasjoner der det er valgt', () => {
    const animation = { ...settings({ color: { hue: 90, chroma: 0.1, lightness: 0.2 } }), overrides: { '1:1': { locked: true }, '0:0': { hue: 0, chroma: 0, lightness: 0.3 } } }
    for (const t of [1, 20, 300]) {
      const f = at(mesh, animation, t)
      expect(f.colors[4]).toEqual(mesh.nodes[4].color)
      expect(f.colors[0].h).toBe(mesh.nodes[0].color.h)
    }
  })

  it('lar farge og bevegelse ha helt ulike hastigheter', () => {
    const colorOnly = settings({ motion: { speed: 0 }, color: { speed: 2 } })
    const a = at(mesh, colorOnly, 1)
    const b = at(mesh, colorOnly, 9)
    expect(a.positions).toEqual(b.positions)
    expect(a.colors).not.toEqual(b.colors)
  })

  it('korrelasjon får nabopunktene til å følge hverandre', () => {
    const corr = (correlation: number) => {
      const xs: number[][] = [[], []]
      for (let t = 0; t < 400; t += 0.5) {
        xs[0].push(channelNoise(3, 1, 4, 0.5, 0.5, t, { speed: 1, loopDuration: null }, correlation))
        xs[1].push(channelNoise(3, 1, 5, 1, 0.5, t, { speed: 1, loopDuration: null }, correlation))
      }
      const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length
      const [ma, mb] = xs.map(mean)
      const cov = mean(xs[0].map((a, i) => (a - ma) * (xs[1][i] - mb)))
      const sd = (v: number[], m: number) => Math.sqrt(mean(v.map((x) => (x - m) ** 2)))
      return cov / (sd(xs[0], ma) * sd(xs[1], mb))
    }
    expect(corr(0.95)).toBeGreaterThan(0.6)
    expect(Math.abs(corr(0))).toBeLessThan(0.35)
  })
})

describe('geometriske sikkerhetsregler', () => {
  it('gir gyldig geometri over mange tidspunkter, seed, parametre og grunnrutenett', () => {
    const random = createRandom(77)
    const bases: MeshGradient[] = [randomColorMesh(3, 3, 1), randomColorMesh(2, 3, 2), randomColorMesh(3, 2, 3), randomColorMesh(2, 2, 4)]
    for (let seed = 1; seed <= 6; seed++) bases.push(randomlyEditedMesh(3, 3, seed, 10))
    let frames = 0
    for (const mesh of bases) {
      for (let k = 0; k < 6; k++) {
        const animation = settings({
          seed: Math.floor(random() * 0xffffffff),
          motion: { amplitudeX: k === 0 ? 1 : random(), amplitudeY: k === 0 ? 1 : random(), speed: random() * 4, correlation: random(), repulsion: random() },
        })
        for (let i = 0; i < 25; i++) {
          const f = at(mesh, animation, random() * 1000)
          frames++
          expect(boundaryIsExact(f, f.positions)).toBe(true)
          expect(isGeometryValid(f, f.positions, f.handles)).toBe(true)
        }
      }
    }
    expect(frames).toBe(1500)
  })

  it('beveger seg jevnt, uten rykk, og bruker sjelden nødbremsen', () => {
    const mesh = randomColorMesh(3, 3, 5)
    const animation = settings({ motion: { amplitudeX: 1, amplitudeY: 1, speed: 2, correlation: 0 } })
    const dt = 1 / 120
    let prev = at(mesh, animation, 0)
    let maxStep = 0
    for (let t = dt; t < 60; t += dt) {
      const f = at(mesh, animation, t)
      expect(f.motionScale).toBe(1)
      for (let i = 0; i < 9; i++) maxStep = Math.max(maxStep, Math.hypot(f.positions[i].x - prev.positions[i].x, f.positions[i].y - prev.positions[i].y))
      prev = f
    }
    // Med 120 bilder i sekundet flytter intet punkt seg mer enn en liten brøkdel av flaten per bilde.
    expect(maxStep).toBeLessThan(0.004)
  })
})

describe('sømløs løkke', () => {
  it('er nøyaktig periodisk, også i hastighet', () => {
    const duration = 12
    const animation = settings({ loop: { enabled: true, duration }, motion: { amplitudeX: 0.8, amplitudeY: 0.8, speed: 1.3 }, color: { hue: 60, speed: 0.7 } })
    const mesh = randomColorMesh(3, 3, 9)
    const h = 1e-3
    for (const t of [0, 2.5, 7]) {
      const a = at(mesh, animation, t)
      const b = at(mesh, animation, t + duration)
      a.positions.forEach((p, i) => {
        expect(b.positions[i].x).toBeCloseTo(p.x, 9)
        expect(b.positions[i].y).toBeCloseTo(p.y, 9)
      })
      a.colors.forEach((c, i) => expect(Math.abs(hueDelta(c.h, b.colors[i].h))).toBeLessThan(1e-6))
      // Hastigheten (endring over et lite steg) er den samme i overgangen.
      const va = at(mesh, animation, t + h).positions[4].x - a.positions[4].x
      const vb = at(mesh, animation, t + duration + h).positions[4].x - b.positions[4].x
      expect(vb).toBeCloseTo(va, 8)
    }
  })

  it('hopper ikke når hastigheten endres under avspilling', () => {
    // Bildet etter en hastighetsendring er nøyaktig det samme som før; bare
    // forløpet videre går fortere. (I løkke gjelder det så lenge antallet hele
    // omløp per løkke er uendret, som for en liten endring.)
    const mesh = randomColorMesh(3, 3, 4)
    for (const loop of [{ enabled: true, duration: 20 }, { enabled: false, duration: 20 }]) {
      const before = settings({ loop, motion: { amplitudeX: 0.8, amplitudeY: 0.8, speed: 1 }, color: { hue: 60, speed: 1 } })
      const after = { ...before, motion: { ...before.motion, speed: 1.002 }, color: { ...before.color, speed: 1.002 } }
      let state = PLAYBACK_START
      for (let k = 0; k < 3600; k++) state = advancePlayback(state, before, 1 / 60)
      const a = animatedFrame(mesh, before, playbackClock(state, before))
      const b = animatedFrame(mesh, after, playbackClock(state, after))
      a.positions.forEach((p, i) => expect(Math.hypot(p.x - b.positions[i].x, p.y - b.positions[i].y)).toBeLessThan(1e-9))
      a.colors.forEach((c, i) => {
        expect(Math.abs(hueDelta(c.h, b.colors[i].h))).toBeLessThan(1e-6)
        expect(Math.abs(c.c - b.colors[i].c)).toBeLessThan(1e-9)
      })
    }
  })

  it('runder frekvensene til hele omløp per løkke', () => {
    const f = effectiveFrequency(0.0713, { speed: 1, loopDuration: 20 })
    expect((f * 20) % 1).toBeCloseTo(0, 10)
    expect(effectiveFrequency(0.0713, { speed: 1, loopDuration: null })).toBe(0.0713)
  })
})

describe('frys til statisk', () => {
  it('gir en statisk gradient som ser nøyaktig ut som bildet', () => {
    const mesh = randomlyEditedMesh(3, 3, 4, 10)
    const animation = settings({ motion: { amplitudeX: 0.9, amplitudeY: 0.9 } })
    const frame = at(mesh, animation, 42)
    const frozen = staticFrame(frameToMesh(frame, mesh))
    expect(frozen.positions).toEqual(frame.positions)
    expect(frozen.colors).toEqual(frame.colors)
    frozen.handles.forEach((h, i) => {
      expect(h.u.x).toBeCloseTo(frame.handles[i].u.x, 12)
      expect(h.v.y).toBeCloseTo(frame.handles[i].v.y, 12)
    })
    expect(createDocument('x', frameToMesh(frame, mesh), null).animation).toBeNull()
  })

  it('gir alltid en gradient som kan lagres og åpnes igjen, også ved største variasjon', () => {
    const animation = settings({
      motion: { amplitudeX: 1, amplitudeY: 1, repulsion: 1 },
      color: { hue: MAX_HUE_VARIATION, chroma: MAX_CHROMA_VARIATION, lightness: MAX_LIGHTNESS_VARIATION },
    })
    for (let seed = 1; seed <= 6; seed++) {
      const mesh = createMesh(3, 3, (r, c) => ({ l: (r + c) % 2 ? 1 : 0, c: c === 1 ? MAX_CHROMA : 0, h: 40 * (r + c) }))
      const source = seed % 2 ? mesh : randomlyEditedMesh(3, 3, seed, 8)
      for (const t of [0, 5.5, 31, 400]) {
        const frozen = frameToMesh(at(source, { ...animation, seed }, t), source)
        const result = parseDocument(serializeDocument(createDocument('fryst', frozen, null)))
        expect(result.ok ? 'ok' : result.error).toBe('ok')
      }
    }
  })
})
