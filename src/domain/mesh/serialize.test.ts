import { describe, expect, it } from 'vitest'
import { frameAt } from './animation'
import { isMeshValid } from './edit'
import { createDocument, defaultAnimation, FORMAT_ID } from './model'
import { listPresets } from './presets'
import { parseDocument, serializeDocument } from './serialize'
import { randomlyEditedMesh } from './testUtils'

describe('JSON-formatet', () => {
  it('går fram og tilbake og gir samme bilde', () => {
    const docs = [
      ...listPresets().map((p) => p.document),
      createDocument('Statisk 6 × 6', randomlyEditedMesh(6, 6, 3), null),
      createDocument('Statisk 2 × 5', randomlyEditedMesh(2, 5, 8), null),
    ]
    for (const doc of docs) {
      const result = parseDocument(serializeDocument(doc))
      expect(result.ok).toBe(true)
      if (!result.ok) continue
      expect(isMeshValid(result.document.mesh)).toBe(true)
      expect(result.document.name).toBe(doc.name)
      // Avrunding til seks desimaler endrer bildet umerkelig.
      const a = frameAt(doc, 12.5)
      const b = frameAt(result.document, 12.5)
      a.positions.forEach((p, i) => {
        expect(b.positions[i].x).toBeCloseTo(p.x, 5)
        expect(b.positions[i].y).toBeCloseTo(p.y, 5)
      })
    }
  })

  it('fyller inn standardverdier for valgfrie felt', () => {
    const minimal = {
      format: FORMAT_ID,
      version: 1,
      mesh: {
        rows: 2,
        cols: 2,
        nodes: [
          { position: { x: 0, y: 0 }, color: { l: 0.5, c: 0.1, h: 20 } },
          { position: { x: 1, y: 0 }, color: { l: 0.5, c: 0.1, h: 80 } },
          { position: { x: 0, y: 1 }, color: { l: 0.5, c: 0.1, h: 140 } },
          { position: { x: 1, y: 1 }, color: { l: 0.5, c: 0.1, h: 400 } },
        ],
      },
      animation: { seed: 5, motion: {}, color: {} },
    }
    const result = parseDocument(minimal)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.document.mesh.interpolation).toBe('smooth')
    expect(result.document.mesh.nodes[0].handles).toEqual({ u: null, v: null })
    expect(result.document.mesh.nodes[3].color.h).toBe(40)
    expect(result.document.animation).toEqual({ ...defaultAnimation(5) })
  })

  it('trekker kantpunkter som ligger litt utenfor, inn på kanten', () => {
    const doc = listPresets()[0].document
    const raw = JSON.parse(serializeDocument(doc))
    raw.mesh.nodes[1].position.y = 0.0004
    const result = parseDocument(raw)
    expect(result.ok && result.document.mesh.nodes[1].position.y).toBe(0)
  })

  it('avviser ugyldige definisjoner med en forståelig melding', () => {
    const good = JSON.parse(serializeDocument(listPresets()[1].document))
    const cases: [unknown, RegExp][] = [
      ['{ ikke json', /ikke gyldig JSON/],
      [{ ...good, format: 'noe annet' }, /format/],
      [{ ...good, mesh: { ...good.mesh, rows: 7 } }, /mesh\.rows/],
      [{ ...good, mesh: { ...good.mesh, nodes: good.mesh.nodes.slice(1) } }, /rader × kolonner/],
      [{ ...good, animation: { ...good.animation, seed: -1 } }, /seed/],
    ]
    for (const [input, message] of cases) {
      const result = parseDocument(input)
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error).toMatch(message)
    }
  })

  it('avviser geometri med kryssende flater', () => {
    const raw = JSON.parse(serializeDocument(listPresets()[1].document))
    raw.mesh.nodes[4].position = { x: 0.02, y: 0.02 }
    const result = parseDocument(raw)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/vrengte/)
  })

  it('avviser animerte gradienter større enn 3 × 3', () => {
    const doc = createDocument('For stor', randomlyEditedMesh(4, 4, 1), defaultAnimation(1))
    const result = parseDocument(serializeDocument(doc))
    expect(result.ok).toBe(false)
  })
})
