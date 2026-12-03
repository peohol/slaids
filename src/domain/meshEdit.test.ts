import { describe, expect, it, vi } from 'vitest'
import { fillBaseColor } from './fill'
import { animatedFrame, clockAt } from './mesh/animation'
import { isMeshValid } from './mesh/edit'
import { GRID_LIMITS, createMesh, defaultAnimation, nodeVariation, overrideKey } from './mesh/model'
import { hexToOklch, isOklchInGamut, MAX_CHROMA } from './mesh/color'
import { randomlyEditedMesh } from './mesh/testUtils'
import {
  animateMesh,
  freezeMesh,
  hasManualHandles,
  meshGridLimits,
  moveMeshNode,
  MESH_NUDGE,
  nudgeMeshNode,
  resetMeshGeometry,
  resetMeshHandles,
  resizeMesh,
  setMeshAnimation,
  setMeshAspectRatio,
  setMeshHandleEnd,
  setMeshInterpolation,
  setMeshNodeColor,
  setMeshNodeRule,
  startingMesh,
} from './meshEdit'
import {
  displayableChroma,
  meshFillFileName,
  meshFillFromDocument,
  meshFillJson,
  normalizeMeshFill,
  type MeshFill,
} from './meshFill'

// Egenskapstestene går gjennom mange tilfeldige rutenett og redigeringer, og hver
// redigering kontrollerer gyldigheten mange ganger på veien; i hele testkjøringen
// deler de maskinen med de andre filene (som testene i `mesh/`).
vi.setConfig({ testTimeout: 30_000 })

function fillOf(mesh = createMesh(3, 3, (row, col) => ({ l: 0.3 + 0.2 * row, c: 0.1, h: 60 * col })), animated = false): MeshFill {
  const result = normalizeMeshFill({ type: 'mesh', mesh, animation: animated ? defaultAnimation(3) : null, aspectRatio: null })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

/** Et resultat er i den lagrede formen: normaliseringen endrer det ikke. */
function expectCanonical(fill: MeshFill): void {
  const again = normalizeMeshFill(fill)
  expect(again.ok && again.value).toEqual(fill)
  expect(isMeshValid(fill.mesh)).toBe(true)
}

describe('mesh-editorens handlinger', () => {
  it('flytter et punkt og gir alltid et gyldig, lagret fyll – også langt utenfor flaten', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const fill = fillOf(randomlyEditedMesh(4, 4, seed))
      for (let index = 0; index < 16; index++) {
        const moved = moveMeshNode(fill, index, { x: (seed * 0.37 + index * 0.21) % 1.8 - 0.4, y: (index * 0.53) % 1.8 - 0.4 })
        expectCanonical(moved)
      }
    }
  })

  it('et midtpunkt følger pekeren, et hjørne står fast', () => {
    const fill = fillOf()
    const moved = moveMeshNode(fill, 4, { x: 0.6, y: 0.45 })
    expect(moved.mesh.nodes[4].position).toEqual({ x: 0.6, y: 0.45 })
    expect(moveMeshNode(fill, 0, { x: 0.3, y: 0.3 })).toEqual(fill)
  })

  it('piltastene flytter et punkt ett trinn, og opp er mindre y', () => {
    const fill = fillOf()
    const { x, y } = fill.mesh.nodes[4].position
    expect(nudgeMeshNode(fill, 4, MESH_NUDGE, 0).mesh.nodes[4].position).toEqual({ x: x + MESH_NUDGE, y })
    expect(nudgeMeshNode(fill, 4, 0, -MESH_NUDGE).mesh.nodes[4].position.y).toBeCloseTo(y - MESH_NUDGE, 6)
  })

  it('et håndtak settes der enden dras, og «Automatiske håndtak» tar det bort igjen', () => {
    const fill = fillOf()
    expect(hasManualHandles(fill, 4)).toBe(false)
    const node = fill.mesh.nodes[4].position
    const pulled = setMeshHandleEnd(fill, 4, 'u', 1, { x: node.x + 0.1, y: node.y - 0.05 })
    expect(hasManualHandles(pulled, 4)).toBe(true)
    expect(pulled.mesh.nodes[4].handles.u).toEqual({ x: 0.1, y: -0.05 })
    // Den andre enden av aksen speiles: et drag i den gir samme håndtak.
    const mirrored = setMeshHandleEnd(fill, 4, 'u', -1, { x: node.x - 0.1, y: node.y + 0.05 })
    expect(mirrored.mesh.nodes[4].handles.u).toEqual({ x: 0.1, y: -0.05 })
    expectCanonical(pulled)
    expect(hasManualHandles(resetMeshHandles(pulled, 4), 4)).toBe(false)
  })

  it('farger holdes innenfor det som kan lagres', () => {
    const fill = fillOf()
    const coloured = setMeshNodeColor(fill, 2, { l: 1.4, c: 2, h: 400 })
    expect(coloured.mesh.nodes[2].color).toEqual({ l: 1, c: MAX_CHROMA, h: 40 })
    expectCanonical(coloured)
    // Den samme fargen er ingen endring.
    expect(setMeshNodeColor(fill, 2, fill.mesh.nodes[2].color)).toEqual(fill)
  })

  it('fargestyrken som kan vises, er fortsatt innenfor sRGB etter lagringen', () => {
    for (let h = 0; h < 360; h += 7) {
      for (const l of [0.123457, 0.5, 0.876543]) {
        const color = { l, c: MAX_CHROMA, h: h + 0.1234567 }
        const fixed = setMeshNodeColor(fillOf(), 0, { ...color, c: displayableChroma(color) })
        expect(isOklchInGamut(fixed.mesh.nodes[0].color, 'srgb')).toBe(true)
      }
    }
  })

  it('«Rett ut rutenettet» gir jevne plasser og beholder fargene', () => {
    const fill = fillOf(randomlyEditedMesh(3, 4, 7))
    const straight = resetMeshGeometry(fill)
    expect(straight).toEqual(fillOf(createMesh(3, 4, (row, col) => fill.mesh.nodes[row * 4 + col].color)))
    expect(straight.mesh.nodes.map((n) => n.color)).toEqual(fill.mesh.nodes.map((n) => n.color))
  })

  it('blandingen byttes', () => {
    const fill = fillOf()
    expect(setMeshInterpolation(fill, 'linear').mesh.interpolation).toBe('linear')
  })

  it('rader og kolonner holdes innenfor grensene, og et animert fyll har lavere tak', () => {
    const fill = fillOf()
    expect(meshGridLimits(fill)).toEqual(GRID_LIMITS.static)
    const big = resizeMesh(fill, 99, 1).fill
    expect([big.mesh.rows, big.mesh.cols]).toEqual([GRID_LIMITS.static.max, GRID_LIMITS.static.min])
    expectCanonical(big)

    const animated = fillOf(createMesh(3, 3, () => ({ l: 0.5, c: 0.1, h: 200 })), true)
    expect(meshGridLimits(animated)).toEqual(GRID_LIMITS.animated)
    expect(resizeMesh(animated, 6, 6).fill.mesh.rows).toBe(GRID_LIMITS.animated.max)
  })

  it('punktregler i en animasjon følger med, og de som faller bort, telles', () => {
    const base = fillOf(createMesh(3, 3, () => ({ l: 0.5, c: 0.1, h: 200 })), true)
    const animation = { ...base.animation!, overrides: { [overrideKey(0, 0)]: { hue: 0 }, [overrideKey(1, 1)]: { hue: 10 }, [overrideKey(2, 2)]: { hue: 20 } } }
    const fill = normalizeMeshFill({ ...base, animation })
    if (!fill.ok) throw new Error(fill.message)
    const { fill: smaller, dropped } = resizeMesh(fill.value, 2, 2)
    // Hjørnene finnes også i 2 × 2; midtpunktet gjør ikke det.
    expect(dropped).toBe(1)
    expect(smaller.animation!.overrides).toEqual({ [overrideKey(0, 0)]: { hue: 0 }, [overrideKey(1, 1)]: { hue: 20 } })
    // Det samme antallet er ingen endring.
    expect(resizeMesh(fill.value, 3, 3)).toEqual({ fill: fill.value, dropped: 0 })
  })

  it('proporsjonene holdes innenfor grensene, og et ugyldig tall endrer ingenting', () => {
    const fill = fillOf()
    expect(setMeshAspectRatio(fill, 2).aspectRatio).toBe(2)
    expect(setMeshAspectRatio(fill, 1e9).aspectRatio).toBe(100)
    expect(setMeshAspectRatio(fill, Number.NaN)).toBe(fill)
    expect(setMeshAspectRatio(setMeshAspectRatio(fill, 2), null).aspectRatio).toBeNull()
  })
})

describe('en ny mesh-gradient', () => {
  it('begynner rundt fargen som fylte, innenfor det skjermen kan vise', () => {
    for (const hex of ['#ff0000', '#00ff40', '#1e3a8a', '#ffffff', '#000000']) {
      const fill = startingMesh(hex)
      expect([fill.mesh.rows, fill.mesh.cols]).toEqual([GRID_LIMITS.default, GRID_LIMITS.default])
      expect(fill.animation).toBeNull()
      for (const node of fill.mesh.nodes) expect(isOklchInGamut(node.color, 'srgb')).toBe(true)
      expectCanonical(fill)
      const base = hexToOklch(hex)!
      const centre = fill.mesh.nodes[4].color
      expect(centre.l).toBeCloseTo(base.l, 1)
      // Lysere øverst til venstre enn nederst til høyre, når det er rom for det.
      if (base.l > 0.1 && base.l < 0.9) expect(fill.mesh.nodes[0].color.l).toBeGreaterThan(fill.mesh.nodes[8].color.l)
    }
  })

  it('er en ny definisjon også når fyllet alt er en mesh-gradient', () => {
    const fill = fillOf(randomlyEditedMesh(3, 3, 3), true)
    const fresh = startingMesh(fill)
    expect([fresh.mesh.rows, fresh.mesh.cols]).toEqual([GRID_LIMITS.default, GRID_LIMITS.default])
    expect(fresh.animation).toBeNull()
    expect(fresh).toEqual(startingMesh(fillBaseColor(fill)))
  })
})

describe('JSON i prototypens format', () => {
  it('går tur-retur med navnet', () => {
    const fill = fillOf(randomlyEditedMesh(4, 3, 5))
    const back = meshFillFromDocument(meshFillJson(fill, 'Solnedgang'))
    expect(back.ok).toBe(true)
    if (!back.ok) return
    expect(back.name).toBe('Solnedgang')
    expect(back.value.mesh).toEqual(fill.mesh)
  })

  it('gir et filnavn uten tegn som skaper trøbbel', () => {
    expect(meshFillFileName('Nordlys over Tromsø!')).toBe('nordlys-over-tromsø.json')
    expect(meshFillFileName('a/b\\c:d')).not.toMatch(/[/\\:]/)
    expect(meshFillFileName('   ')).toBe('mesh-gradient.json')
  })
})

describe('animasjonen i editoren', () => {
  it('«Animer» gir standardinnstillingene med forløpet som ble trukket, og forenkler et for stort rutenett', () => {
    const small = animateMesh(fillOf(), 42)
    expect(small.simplified).toBe(false)
    expect(small.fill.animation).toEqual(defaultAnimation(42))
    expect(small.fill.mesh).toEqual(fillOf().mesh)
    expectCanonical(small.fill)

    const big = resizeMesh(fillOf(), GRID_LIMITS.static.max, GRID_LIMITS.static.max).fill
    const animated = animateMesh(big, 7)
    expect(animated.simplified).toBe(true)
    expect([animated.fill.mesh.rows, animated.fill.mesh.cols]).toEqual([GRID_LIMITS.animated.max, GRID_LIMITS.animated.max])
    expectCanonical(animated.fill)
    // Et fyll som alt er animert, endres ikke.
    expect(animateMesh(animated.fill, 9).fill).toBe(animated.fill)
  })

  it('«Frys» gir bildet som vises, som en gradient som står stille', () => {
    const fill = fillOf(undefined, true)
    for (const time of [0, 3.7, 125]) {
      const clock = clockAt(fill.animation!, time)
      const frozen = freezeMesh(fill, clock)
      expect(frozen.animation).toBeNull()
      expectCanonical(frozen)
      const frame = animatedFrame(fill.mesh, fill.animation!, clock)
      frozen.mesh.nodes.forEach((node, i) => {
        expect(node.position.x).toBeCloseTo(frame.positions[i].x, 3)
        expect(node.position.y).toBeCloseTo(frame.positions[i].y, 3)
      })
    }
    // En statisk gradient fryses ikke.
    const still = fillOf()
    expect(freezeMesh(still, { motion: 5, color: 5 })).toBe(still)
  })

  it('innstillingene endres bare på en animert gradient, og holdes innenfor det som kan lagres', () => {
    const still = fillOf()
    expect(setMeshAnimation(still, (a) => ({ ...a, seed: 1 }))).toBe(still)
    const fill = fillOf(undefined, true)
    const slower = setMeshAnimation(fill, (a) => ({ ...a, motion: { ...a.motion, speed: 0.25 } }))
    expect(slower.animation!.motion.speed).toBe(0.25)
    expectCanonical(slower)
  })
})

describe('punktreglene i editoren', () => {
  it('låser fargen og gir egne verdier felt for felt, og «Felles» tar dem bort igjen', () => {
    const fill = fillOf(undefined, true)
    const key = overrideKey(1, 2)
    const index = 1 * fill.mesh.cols + 2
    const locked = setMeshNodeRule(fill, index, (rule) => ({ ...rule, locked: true }))
    expect(locked.animation!.overrides[key]).toEqual({ locked: true })
    expectCanonical(locked)

    const hue = setMeshNodeRule(locked, index, (rule) => ({ ...rule, locked: undefined, hue: 90 }))
    expect(hue.animation!.overrides[key]).toEqual({ hue: 90 })
    const variation = nodeVariation(hue.animation!, 1, 2)
    expect(variation.values.hue).toBe(90)
    expect(variation.inherited).toEqual({ hue: false, chroma: true, lightness: true })
    // De andre punktene følger fortsatt gradienten.
    expect(nodeVariation(hue.animation!, 0, 0).inherited.hue).toBe(true)

    // Uten regler står punktet ikke i definisjonen.
    const back = setMeshNodeRule(hue, index, (rule) => ({ ...rule, hue: undefined }))
    expect(back.animation!.overrides).toEqual({})
    expectCanonical(back)
    expect(setMeshNodeRule(fillOf(), index, () => ({ locked: true }))).toEqual(fillOf())
  })

  it('importerte regler kan endres, og følger punktene når rutenettet endres', () => {
    const base = fillOf(createMesh(3, 3, () => ({ l: 0.5, c: 0.1, h: 200 })), true)
    const imported = normalizeMeshFill({ ...base, animation: { ...base.animation!, overrides: { [overrideKey(2, 2)]: { chroma: 0.05, lightness: 0.1 } } } })
    if (!imported.ok) throw new Error(imported.message)
    const changed = setMeshNodeRule(imported.value, 8, (rule) => ({ ...rule, chroma: undefined, hue: 30 }))
    expect(changed.animation!.overrides).toEqual({ [overrideKey(2, 2)]: { lightness: 0.1, hue: 30 } })
    const smaller = resizeMesh(changed, 2, 2).fill
    expect(smaller.animation!.overrides).toEqual({ [overrideKey(1, 1)]: { lightness: 0.1, hue: 30 } })
  })
})
