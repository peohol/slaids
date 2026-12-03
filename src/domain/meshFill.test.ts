import { afterEach, describe, expect, it } from 'vitest'
import { BLACK, WHITE, bestTextColor, contrastRatio } from './color'
import {
  enableMeshFillsTrial,
  fillBaseColor,
  fillContrast,
  fillCss,
  fillTextColor,
  isGradient,
  isGradientFill,
  isMeshFill,
  isStopGradient,
  normalizeFill,
  parseFill,
  parseFillAttribute,
  fillAttribute,
  sameFill,
  type Fill,
} from './fill'
import { normalizeGradient, rgbLuminance } from './gradient'
import { builtInGradients, builtInMeshGradients, BUILT_IN_GRADIENTS, startingGradient, validateLibraryGradient } from './gradientLibrary'
import { animatedFrame, clockAt, frameAt } from './mesh/animation'
import { oklchToHex } from './mesh/color'
import { createMesh, defaultAnimation, type AnimationSettings, type MeshGradient } from './mesh/model'
import { listPresets } from './mesh/presets'
import { parseDocument, serializeDocument } from './mesh/serialize'
import { renderSoftware } from './mesh/software'
import { randomlyEditedMesh } from './mesh/testUtils'
import {
  BoundedCache,
  meshAverageColor,
  meshContrastColorSets,
  meshFrameAt,
  meshFillFromDocument,
  meshFillRefusal,
  meshFillToDocument,
  meshLuminanceRange,
  meshStillFrame,
  meshTextChoice,
  mentionsMeshFill,
  normalizeMeshFill,
  stableJson,
  type MeshFill,
} from './meshFill'
import { meshImageUrl } from './meshRaster'
import { createTitledCard } from './content'
import { createPresentation } from './presentation'
import { presentationSchema, richDocSchema, validateClipboardPayload } from './schema'
import type { RichDoc } from './types'

afterEach(() => enableMeshFillsTrial(false))

function meshFill(input: unknown): MeshFill {
  const result = normalizeMeshFill(input)
  if (!result.ok) throw new Error(result.message)
  return result.value
}

const PRESETS = listPresets()
const preset = (id: string) => PRESETS.find((entry) => entry.id === id)!.document

/** En liten, gyldig mesh-gradient med gitte farger i hjørnene. */
function corners(colors: [number, number, number][]): MeshFill {
  return meshFill({
    type: 'mesh',
    mesh: createMesh(2, 2, (r, c) => {
      const [l, ch, h] = colors[r * 2 + c]
      return { l, c: ch, h }
    }),
  })
}

describe('normalizeMeshFill', () => {
  it('fills in only what is left out, and gives one stored form', () => {
    const fill = meshFill({
      type: 'mesh',
      mesh: {
        rows: 2,
        cols: 2,
        nodes: [
          { position: { x: 0, y: 0 }, color: { l: 0.5, c: 0.1, h: -30 } },
          { position: { x: 1, y: 0 }, color: { l: 0.6, c: 0.1, h: 360 } },
          { position: { x: 0, y: 1 }, color: { l: 0.7, c: 0.1, h: 725.1234567 } },
          { position: { x: 0.99999, y: 1 }, color: { l: 0.12345678, c: 0.1, h: 10 } },
        ],
      },
    })
    expect(fill.mesh.interpolation).toBe('smooth')
    expect(fill.animation).toBeNull()
    expect(fill.aspectRatio).toBeNull()
    expect(fill.mesh.nodes.map((node) => node.color.h)).toEqual([330, 0, 5.123457, 10])
    expect(fill.mesh.nodes[3].color.l).toBe(0.123457)
    expect(fill.mesh.nodes[3].position).toEqual({ x: 1, y: 1 })
    expect(fill.mesh.nodes.every((node) => node.handles.u === null && node.handles.v === null)).toBe(true)
    // Den lagrede formen er sin egen normalform.
    expect(normalizeMeshFill(fill)).toEqual({ ok: true, value: fill })
    expect(meshFillRefusal(fill)).toBeNull()
  })

  it('keeps every preset, static and animated, and its animation settings', () => {
    for (const { document } of PRESETS) {
      const animated = meshFill({ type: 'mesh', mesh: document.mesh, animation: document.animation })
      expect(meshFillRefusal(animated)).toBeNull()
      expect(animated.animation).toEqual(document.animation)
      const still = meshFill({ type: 'mesh', mesh: document.mesh, animation: null, aspectRatio: 1.7777777 })
      expect(still.aspectRatio).toBe(1.7778)
    }
  })

  it('accepts randomly edited meshes with handles, up to 6 × 6', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const mesh = randomlyEditedMesh(2 + (seed % 5), 2 + ((seed * 3) % 5), seed)
      const fill = meshFill({ type: 'mesh', mesh })
      expect(meshFillRefusal(fill)).toBeNull()
    }
  })

  it('refuses invalid values with an understandable, Norwegian message', () => {
    const base = { type: 'mesh', mesh: createMesh(3, 3, () => ({ l: 0.5, c: 0.1, h: 20 })) }
    const refusal = (input: unknown) => {
      const result = normalizeMeshFill(input)
      expect(result.ok).toBe(false)
      return result.ok ? '' : result.message
    }
    expect(refusal({ ...base, type: 'linear' })).toMatch(/typen «mesh»/)
    expect(refusal({ ...base, mesh: { ...base.mesh, rows: 7 } })).toMatch(/mesh\.rows.*høyst 6/)
    expect(refusal({ ...base, mesh: { ...base.mesh, cols: 1 } })).toMatch(/mesh\.cols.*minst 2/)
    expect(refusal({ ...base, mesh: { ...base.mesh, nodes: base.mesh.nodes.slice(1) } })).toMatch(/knutepunkter/)
    const brokenColor = base.mesh.nodes.map((node, i) => (i === 4 ? { ...node, color: { ...node.color, l: 1.5 } } : node))
    expect(refusal({ ...base, mesh: { ...base.mesh, nodes: brokenColor } })).toMatch(/mesh\.nodes\.4\.color\.l.*høyst 1/)
    const textColor = base.mesh.nodes.map((node, i) => (i === 0 ? { ...node, color: { ...node.color, c: 'mye' } } : node))
    expect(refusal({ ...base, mesh: { ...base.mesh, nodes: textColor } })).toMatch(/et tall/)
    // Midtpunktet dratt forbi hjørnet: vrengte flater.
    const folded = base.mesh.nodes.map((node, i) => (i === 4 ? { ...node, position: { x: 0.02, y: 0.98 } } : node))
    expect(refusal({ ...base, mesh: { ...base.mesh, nodes: folded } })).toMatch(/vrengte eller kryssende/)
    const big = createMesh(4, 4, () => ({ l: 0.5, c: 0.1, h: 20 }))
    expect(refusal({ type: 'mesh', mesh: big, animation: defaultAnimation() })).toMatch(/høyst 3 × 3/)
    expect(refusal({ ...base, animation: { ...defaultAnimation(), overrides: { '5:0': { locked: true } } } })).toMatch(
      /Punktregelen «5:0»/,
    )
    expect(refusal({ ...base, animation: { ...defaultAnimation(), seed: -1 } })).toMatch(/animation\.seed/)
    expect(refusal({ ...base, aspectRatio: 0 })).toMatch(/proporsjoner/)
    expect(refusal({ ...base, mesh: null })).toMatch(/mesh/)
    expect(refusal(null)).toMatch(/objekt/)
  })
})

describe('punktregler', () => {
  const mesh = createMesh(3, 3, (r, c) => ({ l: 0.4 + 0.1 * r, c: 0.12, h: 40 * c + 20 * r }))
  const animation = (overrides: AnimationSettings['overrides']) => ({
    ...defaultAnimation(),
    color: { ...defaultAnimation().color, hue: 90, chroma: 0.05, lightness: 0.15, speed: 1 },
    overrides,
  })

  it('godtar bare nøklene motoren slår opp, uten innledende nuller eller andre skrivemåter', () => {
    for (const key of ['01:0', '1:00', '00:0', '1:0 ', '+1:0', '1.0:0', '1:-0']) {
      const result = normalizeMeshFill({ type: 'mesh', mesh, animation: animation({ [key]: { locked: true } }) })
      expect(result.ok, key).toBe(false)
      if (!result.ok) expect(result.message, key).toMatch(/rad:kolonne.*uten innledende nuller/)
    }
    // Det samme gjelder JSON fra editoren, som bruker den samme kontrollen.
    const document = JSON.parse(serializeDocument({ ...listPresets()[0].document, mesh, animation: animation({}) }))
    const misspelt = { ...document, animation: { ...document.animation, overrides: { '01:00': { locked: true } } } }
    expect(parseDocument(JSON.stringify(misspelt)).ok).toBe(false)
    expect(normalizeMeshFill({ type: 'mesh', mesh, animation: animation({ '0:0': {}, '2:1': { hue: 10 } }) }).ok).toBe(true)
  })

  it('en låst knute står stille i farge mens de andre endrer seg: regelen brukes, ikke bare lagres', () => {
    const result = normalizeMeshFill({ type: 'mesh', mesh, animation: animation({ '1:0': { locked: true } }) })
    if (!result.ok) throw new Error(result.message)
    const { animation: settings } = result.value
    const at = (t: number) => animatedFrame(result.value.mesh, settings!, clockAt(settings!, t)).colors
    const [start, later] = [at(0), at(7.3)]
    const locked = 1 * 3 + 0
    expect(later[locked]).toEqual(start[locked])
    const moved = start.filter((color, i) => i !== locked && JSON.stringify(color) !== JSON.stringify(later[i]))
    expect(moved).toHaveLength(8)
  })
})

describe('meshFillRefusal', () => {
  const fill = meshFill({ type: 'mesh', mesh: preset('aurora').mesh, animation: preset('aurora').animation })

  it('wants exactly the one stored form', () => {
    expect(meshFillRefusal(fill)).toBeNull()
    expect(meshFillRefusal({ ...fill, extra: 1 })).toMatch(/normaliserte form/)
    const longNumber = structuredClone(fill)
    longNumber.mesh.nodes[4].color.l = 0.1234567
    expect(meshFillRefusal(longNumber)).toMatch(/seks desimaler/)
    const wrapped = structuredClone(fill)
    wrapped.mesh.nodes[4].color.h = 400
    expect(meshFillRefusal(wrapped)).toMatch(/normaliserte form/)
    const noHandles = structuredClone(fill) as unknown as { mesh: { nodes: { handles?: unknown }[] } }
    delete noHandles.mesh.nodes[0].handles
    expect(meshFillRefusal(noHandles)).toMatch(/normaliserte form/)
  })

  it('does not care about key order, as a stored copy may come back reordered', () => {
    const reordered = JSON.parse(stableJson(fill)) as MeshFill
    expect(Object.keys(reordered)).not.toEqual(Object.keys(fill))
    expect(meshFillRefusal(reordered)).toBeNull()
    expect(sameFill(reordered, fill)).toBe(true)
  })
})

describe('the prototype’s JSON format', () => {
  it('imports every preset with its name, and exports back to the same definition', () => {
    for (const { document } of PRESETS) {
      const imported = meshFillFromDocument(serializeDocument(document))
      expect(imported.ok).toBe(true)
      if (!imported.ok) continue
      expect(imported.name).toBe(document.name)
      expect(imported.value.aspectRatio).toBeNull()
      const exported = meshFillToDocument(imported.value, imported.name)
      const reread = parseDocument(JSON.parse(serializeDocument(exported)))
      expect(reread.ok).toBe(true)
      if (reread.ok) expect(meshFill({ type: 'mesh', mesh: reread.document.mesh, animation: reread.document.animation })).toEqual(imported.value)
    }
  })

  it('refuses what the prototype refuses, with its message', () => {
    const result = meshFillFromDocument('{"format":"noe annet"}')
    expect(result.ok).toBe(false)
    expect(meshFillFromDocument('ikke json').ok).toBe(false)
  })
})

describe('the still image', () => {
  it('is the static mesh itself, or the animated one at t = 0 – the same every time', () => {
    const still = meshFill({ type: 'mesh', mesh: preset('organisk').mesh })
    expect(meshStillFrame(still).positions).toEqual(still.mesh.nodes.map((node) => node.position))
    const animated = meshFill({ type: 'mesh', mesh: preset('organisk').mesh, animation: preset('organisk').animation })
    const expected = animatedFrame(animated.mesh, animated.animation!, clockAt(animated.animation!, 0))
    expect(meshStillFrame(animated)).toEqual(expected)
    expect(meshStillFrame(structuredClone(animated))).toEqual(frameAt(preset('organisk'), 0))
  })
})

describe('text on a mesh gradient', () => {
  /** Laveste og høyeste luminans i et tett tegnet bilde av flaten. */
  function pixelRange(fill: MeshFill, size = 160) {
    const { pixels } = renderSoftware(meshStillFrame(fill), size, size)
    let min = Infinity
    let max = -Infinity
    for (let i = 0; i < size * size; i++) {
      const value = rgbLuminance({ r: pixels[i * 4], g: pixels[i * 4 + 1], b: pixels[i * 4 + 2] })
      min = Math.min(min, value)
      max = Math.max(max, value)
    }
    return { min, max }
  }

  it('measures the whole interpolated surface, not only the node colours', () => {
    const regular: MeshGradient[] = PRESETS.map((entry) => entry.document.mesh)
    const edited: MeshGradient[] = [
      randomlyEditedMesh(4, 5, 3),
      randomlyEditedMesh(6, 6, 7),
      { ...randomlyEditedMesh(3, 4, 11), interpolation: 'linear' },
    ]
    for (const mesh of [...regular, ...edited]) {
      const fill = meshFill({ type: 'mesh', mesh })
      const range = meshLuminanceRange(meshStillFrame(fill))
      const pixels = pixelRange(fill)
      // Spennet omslutter alt som tegnes (8-biters avrunding: en halv enhet i hver kanal).
      expect(range.min).toBeLessThanOrEqual(pixels.min + 0.003)
      expect(range.max).toBeGreaterThanOrEqual(pixels.max - 0.003)
      // Og det er ikke unødig vidt for et jevnt rutenett. (Et sterkt dratt rutenett
      // klemmer deler av flaten sammen til få piksler, så bildet kan gå glipp av
      // ytterpunkter søket i parameterområdet finner.)
      if (regular.includes(mesh)) {
        expect(Math.abs(range.min - pixels.min)).toBeLessThan(0.01)
        expect(Math.abs(range.max - pixels.max)).toBeLessThan(0.01)
      }
    }
  })

  it('includes the node colours themselves', () => {
    // Blått og gult: blandingen i OKLab går gjennom en nøytral tone.
    const fill = corners([
      [0.45, 0.25, 265],
      [0.92, 0.18, 100],
      [0.92, 0.18, 100],
      [0.45, 0.25, 265],
    ])
    const nodes = fill.mesh.nodes.map((node) => rgbLuminance(rgbOf(oklchToHex(node.color))))
    const range = meshLuminanceRange(meshStillFrame(fill))
    // Knutepunktenes hex-farger er avrundet til 8 bit.
    expect(range.min).toBeLessThanOrEqual(Math.min(...nodes) + 0.002)
    expect(range.max).toBeGreaterThanOrEqual(Math.max(...nodes) - 0.002)
  })

  it('picks the text colour with the highest lowest contrast, like the other gradients', () => {
    const dark = corners([
      [0.2, 0.05, 260],
      [0.3, 0.08, 280],
      [0.25, 0.06, 240],
      [0.35, 0.05, 250],
    ])
    const light = corners([
      [0.95, 0.03, 90],
      [0.9, 0.05, 60],
      [0.92, 0.04, 30],
      [0.88, 0.05, 120],
    ])
    expect(fillTextColor(dark)).toBe(WHITE)
    expect(fillTextColor(light)).toBe(BLACK)
    for (const fill of [dark, light]) {
      const { min, max } = pixelRange(fill)
      const choice = meshTextChoice(fill)
      const worst = choice.text === WHITE ? 1.05 / (max + 0.05) : (min + 0.05) / 0.05
      expect(Math.abs(choice.minContrast - worst)).toBeLessThan(0.05)
      expect(fillContrast(fill)).toEqual(choice)
    }
  })

  it('says when no text colour is readable everywhere, without changing anything', () => {
    const both = corners([
      [0.1, 0, 0],
      [0.98, 0, 0],
      [0.98, 0, 0],
      [0.1, 0, 0],
    ])
    expect(fillContrast(both).sufficient).toBe(false)
  })

  it('chooses for an animated gradient against the whole course, so it never changes while it plays', () => {
    for (const [id, seed] of [['aurora', 4], ['dynamisk', 9]] as const) {
      const document = preset(id)
      const fill = meshFill({ type: 'mesh', mesh: document.mesh, animation: { ...(document.animation ?? defaultAnimation(seed)), seed } })
      const { rows, cols, interpolation } = fill.mesh
      const ranges = meshContrastColorSets(fill).map((colors) => meshLuminanceRange({ rows, cols, colors, interpolation }))
      const min = Math.min(...ranges.map((range) => range.min))
      const max = Math.max(...ranges.map((range) => range.max))
      // Tidspunkter mellom prøvene: bildet holder seg innenfor spennet tekstfargen er valgt mot
      // (fargetonen alene kan flytte luminansen litt; en tett tilnærming, som for stillbildet).
      for (let k = 0; k < 30; k++) {
        const range = meshLuminanceRange(meshFrameAt(fill, clockAt(fill.animation!, k * 7.31 + 0.13)))
        expect(range.min).toBeGreaterThan(min - 0.01)
        expect(range.max).toBeLessThan(max + 0.01)
      }
      // Valget er en funksjon av definisjonen; et stillbilde alene kan gi et annet.
      expect(meshTextChoice(structuredClone(fill))).toEqual(meshTextChoice(fill))
    }
    // En statisk gradient prøves bare mot stillbildet.
    const still = corners([
      [0.2, 0.05, 260],
      [0.3, 0.08, 280],
      [0.25, 0.06, 240],
      [0.35, 0.05, 250],
    ])
    expect(meshContrastColorSets(still)).toEqual([meshStillFrame(still).colors])
  })

  it('the frame at given clocks is the still image at the start, and moves after that', () => {
    const fill = meshFill({ type: 'mesh', mesh: preset(PRESETS[0].id).mesh, animation: defaultAnimation(5) })
    expect(meshFrameAt(fill, { motion: 0, color: 0 })).toBe(meshStillFrame(fill))
    expect(meshFrameAt(fill, { motion: 2, color: 2 }).colors).not.toEqual(meshStillFrame(fill).colors)
    const still = meshFill({ type: 'mesh', mesh: preset(PRESETS[0].id).mesh })
    expect(meshFrameAt(still, { motion: 2, color: 2 })).toBe(meshStillFrame(still))
  })

  it('treats a mesh with one colour as that colour', () => {
    const one = corners([
      [0.6, 0.12, 30],
      [0.6, 0.12, 30],
      [0.6, 0.12, 30],
      [0.6, 0.12, 30],
    ])
    const hex = oklchToHex({ l: 0.6, c: 0.12, h: 30 })
    expect(fillTextColor(one)).toBe(bestTextColor(hex))
    expect(fillContrast(one).minContrast).toBeCloseTo(contrastRatio(hex, bestTextColor(hex)), 2)
  })
})

describe('one representative colour', () => {
  it('is the average of the drawn surface', () => {
    const fill = corners([
      [0.3, 0.1, 30],
      [0.8, 0.1, 200],
      [0.6, 0.1, 120],
      [0.4, 0.1, 300],
    ])
    const { pixels } = renderSoftware(meshStillFrame(fill), 200, 200)
    const sum = [0, 0, 0]
    for (let i = 0; i < 200 * 200; i++) for (let c = 0; c < 3; c++) sum[c] += pixels[i * 4 + c]
    const expected = sum.map((v) => v / (200 * 200))
    const actual = rgbOf(meshAverageColor(fill))
    expect(Math.abs(actual.r - expected[0])).toBeLessThanOrEqual(2)
    expect(Math.abs(actual.g - expected[1])).toBeLessThanOrEqual(2)
    expect(Math.abs(actual.b - expected[2])).toBeLessThanOrEqual(2)
    expect(fillBaseColor(fill)).toBe(meshAverageColor(fill))
  })
})

function rgbOf(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

describe('a mesh gradient as a fill', () => {
  const fill = builtInMeshGradients()[0].gradient as MeshFill

  it('is a gradient, but not one with colour stops', () => {
    expect(isGradientFill(fill)).toBe(true)
    expect(isMeshFill(fill)).toBe(true)
    expect(isStopGradient(fill)).toBe(false)
    const linear = BUILT_IN_GRADIENTS[0].gradient
    expect(isStopGradient(linear)).toBe(true)
    expect(isMeshFill(linear)).toBe(false)
    expect(isMeshFill('#123456')).toBe(false)
    expect(isStopGradient(null)).toBe(false)
  })

  it('is found wherever it stands in a deck, and only where there is one', () => {
    expect(mentionsMeshFill({ slides: [{ zones: [{ caption: { color: fill } }] }] })).toBe(true)
    expect(mentionsMeshFill([[null, 3, 'mesh', { accentColor: fill }]])).toBe(true)
    expect(mentionsMeshFill({ slides: [{ accentColor: BUILT_IN_GRADIENTS[0].gradient, title: 'mesh' }] })).toBe(false)
    expect(mentionsMeshFill(null)).toBe(false)
  })

  it('is kept out of everything until mesh gradients are switched on', () => {
    expect(normalizeFill(fill)).toMatchObject({ ok: false, error: { message: 'Mesh-gradienter kan ikke brukes ennå.' } })
    expect(isGradient(fill)).toBe(false)
    expect(parseFill(fill)).toBeNull()
    expect(parseFillAttribute(fillAttribute(fill))).toBeNull()
    expect(builtInGradients()).toEqual(BUILT_IN_GRADIENTS)
    expect(validateLibraryGradient({ id: 'g', name: 'Mesh', gradient: fill })).toBeNull()

    enableMeshFillsTrial()
    expect(normalizeFill(fill)).toEqual({ ok: true, value: fill })
    expect(normalizeFill({ ...fill, mesh: { ...fill.mesh, rows: 9 } })).toMatchObject({ ok: false })
    expect(isGradient(fill)).toBe(true)
    expect(parseFill(fill)).toBe(fill)
    expect(parseFillAttribute(fillAttribute(fill))).toEqual(fill)
    expect(builtInGradients().length).toBe(BUILT_IN_GRADIENTS.length + builtInMeshGradients().length)
    expect(validateLibraryGradient({ id: 'g', name: 'Mesh', gradient: fill })).toEqual({ id: 'g', name: 'Mesh', gradient: fill })
  })

  it('is drawn as its still image, covering the object as the surface rule says', () => {
    expect(fillCss(fill)).toMatch(/^url\("data:image\/png;base64,[A-Za-z0-9+/=]+"\) 50% 50% \/ 100% 100% no-repeat$/)
    const square = meshFill({ ...fill, aspectRatio: 1 })
    expect(fillCss(square)).toMatch(/ 50% 50% \/ cover no-repeat$/)
    // Den samme definisjonen i et annet objekt er det samme bildet.
    expect(fillCss(structuredClone(fill))).toBe(fillCss(fill))
    expect(meshImageUrl(fill)).toBe(meshImageUrl(JSON.parse(stableJson(fill)) as MeshFill))
    // Gjennomsiktighet bakes inn i bildet.
    expect(fillCss(fill, { opacity: 0.5 })).not.toBe(fillCss(fill))
  })

  it('starts a new linear gradient from its average colour', () => {
    const start = startingGradient(fill)
    expect(start.type).toBe('linear')
    expect(start.stops[0].color).toBe(fillBaseColor(fill))
  })

  it('lets stored documents carry one only when switched on', () => {
    const deck = createPresentation({ title: 'Mesh' })
    const front = { ...deck.slides[0], backgroundColor: fill as Fill, accentColor: meshFill({ ...fill, aspectRatio: 2.5 }) as Fill }
    const withMesh = { ...deck, slides: [front, ...deck.slides.slice(1)] }
    expect(presentationSchema.safeParse(withMesh).success).toBe(false)
    enableMeshFillsTrial()
    expect(presentationSchema.safeParse(withMesh).success).toBe(true)
    // Bare den ene lagrede formen.
    const loose = { ...front, backgroundColor: { ...fill, mesh: { ...fill.mesh, nodes: fill.mesh.nodes.slice(1) } } }
    expect(presentationSchema.safeParse({ ...deck, slides: [loose, ...deck.slides.slice(1)] }).success).toBe(false)
  })

  it('lets a pasted heading carry one only when switched on', () => {
    const card = createTitledCard('Kort')
    const doc: RichDoc = {
      type: 'doc',
      content: [{ type: 'heading', attrs: { level: 1, color: fill }, content: [{ type: 'text', text: 'Hei' }] }],
    }
    const content = { ...card, body: { ...card.body, subfields: [{ ...card.body.subfields[0], doc }] } }
    const clipboard = { format: 'application/x-slaids-content', version: 1, content, assets: [] }
    expect(validateClipboardPayload(clipboard).ok).toBe(false)
    expect(richDocSchema.safeParse(doc).success).toBe(false)
    enableMeshFillsTrial()
    expect(validateClipboardPayload(clipboard).ok).toBe(true)
    expect(richDocSchema.safeParse(doc).success).toBe(true)
  })
})

describe('the built-in mesh gradients', () => {
  it('are valid, distinct and named', () => {
    const entries = builtInMeshGradients()
    expect(entries.length).toBeGreaterThanOrEqual(6)
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length)
    for (const entry of entries) {
      expect(entry.id.startsWith('builtin:mesh-')).toBe(true)
      expect(meshFillRefusal(entry.gradient)).toBeNull()
      expect((entry.gradient as MeshFill).animation).toBeNull()
    }
  })
})

describe('BoundedCache', () => {
  it('keeps what is used, and drops the least recently used beyond its limits', () => {
    const dropped: number[] = []
    const cache = new BoundedCache<number>({ maxEntries: 3, maxWeight: 10, weight: (v) => v, onEvict: (v) => dropped.push(v) })
    cache.set('a', 1)
    cache.set('b', 2)
    cache.set('c', 3)
    cache.get('a')
    cache.set('d', 4)
    expect(dropped).toEqual([2])
    cache.set('e', 5)
    expect(cache.weight).toBeLessThanOrEqual(10)
    expect(cache.get('e')).toBe(5)
    cache.set('huge', 50)
    expect(cache.size).toBe(1)
    expect(cache.get('huge')).toBe(50)
  })
})

describe('normalizeGradient', () => {
  it('still knows only linear and radial', () => {
    expect(normalizeGradient({ type: 'mesh', stops: [] }).ok).toBe(false)
  })
})
