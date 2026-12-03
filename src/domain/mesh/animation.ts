/**
 * Gradientens tilstand i et gitt tidspunkt.
 *
 * Et bilde (`MeshFrame`) er det rendereren trenger: posisjoner, oppløste
 * håndtak og farger. En statisk gradient har ett bilde. For en animert gradient
 * regnes bildet direkte fra definisjonen, seedet og klokken – aldri fra
 * forrige bilde – så resultatet er uavhengig av bildefrekvensen og kan
 * gjenskapes nøyaktig.
 *
 * Geometriske sikkerhetsregler, i rekkefølge:
 *  1. Hjørnene står fast, og kantpunktene beveger seg bare langs sin kant, så
 *     flaten alltid er dekket helt ut til kantene.
 *  2. Hvert punkt har et avgrenset bevegelsesområde rundt grunnposisjonen,
 *     regnet fra avstanden til naboene. Amplituden er en andel av dette, og
 *     støyen er mettet (tanh), så grensen aldri passeres – uten harde kutt.
 *  3. Nabopunktenes bevegelser kan korreleres (de beveger seg i flokk).
 *  4. Myk frastøtning skyver naboer fra hverandre når de kommer nærmere enn en
 *     andel av grunnavstanden, med en kraft som vokser glatt fra null.
 *  5. Til slutt kontrolleres hele trekantnettet. Er en flate likevel vrengt
 *     (bare mulig med et sterkt deformert grunnrutenett), skaleres alle
 *     forskyvningene ned med samme faktor til flaten er gyldig. Faktoren
 *     regnes ut på nytt for hvert tidspunkt og endrer seg kontinuerlig.
 */

import { clampOklch, normalizeHue, MAX_CHROMA, type Oklch } from './color'
import { CHECK_SEGMENTS, isGeometryValid, resolveHandles, type ResolvedHandles } from './geometry'
import { softLimit, softOffset } from './math'
import {
  boundaryOf,
  nodeVariation,
  type AnimationSettings,
  type ColorInterpolation,
  type MeshGradient,
  type MeshGradientDocument,
  type Vec2,
} from './model'
import { channelNoise, type Timing } from './noise'

export interface MeshFrame {
  rows: number
  cols: number
  positions: Vec2[]
  handles: ResolvedHandles[]
  colors: Oklch[]
  interpolation: ColorInterpolation
  /** Hvor stor del av den ønskede bevegelsen som ble brukt (1 = alt). Under 1 bare når regel 5 slo inn. */
  motionScale: number
}

/** Klokkene for bevegelse og farge, i «hastighetssekunder». */
export interface AnimationClock {
  motion: number
  color: number
}

export function clockAt(animation: AnimationSettings, t: number): AnimationClock {
  return { motion: animation.motion.speed * t, color: animation.color.speed * t }
}

/**
 * Avspilling der hastigheten kan endres underveis. Klokkene integreres
 * (klokke += hastighet · dt), så en endret hastighet ikke får bildet til å
 * hoppe. `time` er medgått tid i sekunder.
 */
export interface PlaybackState extends AnimationClock {
  time: number
}

export const PLAYBACK_START: PlaybackState = { motion: 0, color: 0, time: 0 }

export function advancePlayback(state: PlaybackState, animation: AnimationSettings, dt: number): PlaybackState {
  return {
    motion: state.motion + animation.motion.speed * dt,
    color: state.color + animation.color.speed * dt,
    time: state.time + dt,
  }
}

/**
 * Klokkene som skal tegnes. I løkke er frekvensene regnet ut fra hastigheten
 * (hele omløp per løkke), så fasen er omløp · tid / varighet. Da må klokken være
 * hastighet · tid; den integrerte klokken ville gitt et hopp i fasen ved hver
 * hastighetsendring. Fasen endrer seg da bare når antallet omløp gjør det.
 */
export function playbackClock(state: PlaybackState, animation: AnimationSettings): AnimationClock {
  return animation.loop.enabled ? clockAt(animation, state.time) : { motion: state.motion, color: state.color }
}

/**
 * Andel av det målte bevegelsesområdet (se `safeRadii`) et punkt får bruke.
 * Under halvparten, fordi naboene kan bevege seg mot hverandre samtidig.
 */
export const SAFE_FRACTION = 0.32
/** Naboer som kommer nærmere enn denne andelen av grunnavstanden, frastøtes. */
export const REPULSION_DISTANCE = 0.75

const CHANNEL = { x: 1, y: 2, l: 3, c: 4, h: 5 } as const

export function staticFrame(mesh: MeshGradient): MeshFrame {
  const positions = mesh.nodes.map((n) => n.position)
  return {
    rows: mesh.rows,
    cols: mesh.cols,
    positions,
    handles: resolveHandles(mesh, positions, mesh.nodes.map((n) => n.handles)),
    colors: mesh.nodes.map((n) => n.color),
    interpolation: mesh.interpolation,
    motionScale: 1,
  }
}

function timing(animation: AnimationSettings, speed: number): Timing {
  return { speed, loopDuration: animation.loop.enabled ? animation.loop.duration : null }
}

/** Grovere inndeling i målingen av bevegelsesområdet; bildekontrollen (regel 5) bruker full oppløsning. */
const RADIUS_SEGMENTS = 16

/** Retningene bevegelsesområdet måles i: hver 45. grad. */
const DIRECTIONS = 8

const radiusCache = new WeakMap<MeshGradient, number[][]>()

/**
 * Trygt bevegelsesområde for hvert punkt, målt på grunnrutenettet: hvor langt
 * punktet alene kan flyttes i hver av åtte retninger før en flate blir ugyldig,
 * ganget med {@link SAFE_FRACTION}. Kantpunkter måles bare langs kanten.
 * Området er altså ikke en sirkel: et punkt i et trangt hjørne av et sterkt
 * deformert rutenett kan fortsatt bevege seg fritt den veien det er plass.
 *
 * Regnes én gang per grunnrutenett (hurtiglagret per objekt).
 */
export function safeRadii(mesh: MeshGradient): number[][] {
  const cached = radiusCache.get(mesh)
  if (cached) return cached
  const base = mesh.nodes.map((n) => n.position)
  const manual = mesh.nodes.map((n) => n.handles)
  const valid = (positions: Vec2[]) => isGeometryValid(mesh, positions, resolveHandles(mesh, positions, manual, base), RADIUS_SEGMENTS)
  const reach = 0.5
  const radii = mesh.nodes.map((_node, i) => {
    const edge = boundaryOf(mesh, Math.floor(i / mesh.cols), i % mesh.cols)
    const canX = !edge.left && !edge.right
    const canY = !edge.top && !edge.bottom
    const measured = new Map<string, number>()
    return Array.from({ length: DIRECTIONS }, (_, k) => {
      const a = (k * 2 * Math.PI) / DIRECTIONS
      const d = { x: canX ? Math.round(Math.cos(a) * 1e9) / 1e9 : 0, y: canY ? Math.round(Math.sin(a) * 1e9) / 1e9 : 0 }
      const len = Math.hypot(d.x, d.y)
      if (len < 1e-6) return 0
      d.x /= len
      d.y /= len
      const key = `${d.x},${d.y}`
      const known = measured.get(key)
      if (known !== undefined) return known
      const inside = (s: number) => {
        const q = { x: base[i].x + d.x * s, y: base[i].y + d.y * s }
        return q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1 && valid(base.map((p, j) => (j === i ? q : p)))
      }
      let lo = 0
      let hi = reach
      if (inside(hi)) lo = hi
      else {
        for (let step = 0; step < 6; step++) {
          const mid = (lo + hi) / 2
          if (inside(mid)) lo = mid
          else hi = mid
        }
      }
      measured.set(key, SAFE_FRACTION * lo)
      return SAFE_FRACTION * lo
    })
  })
  radiusCache.set(mesh, radii)
  return radii
}

/** Bevegelsesområdet i retningen `angle`, glatt interpolert mellom de målte retningene (uten oversving). */
export function radiusInDirection(radii: number[], angle: number): number {
  const n = radii.length
  const pos = ((angle / (2 * Math.PI)) * n + n) % n
  const k = Math.floor(pos) % n
  const f = pos - Math.floor(pos)
  const w = f * f * (3 - 2 * f)
  return radii[k] + (radii[(k + 1) % n] - radii[k]) * w
}

/**
 * Retningene et punkt kan bevege seg i: ikke på tvers av en kant, og ikke
 * langs en akse med variasjon 0. Gjelder både bevegelsen og frastøtningen.
 */
function freeAxes(mesh: MeshGradient, motion: AnimationSettings['motion'], index: number): { x: boolean; y: boolean } {
  const edge = boundaryOf(mesh, Math.floor(index / mesh.cols), index % mesh.cols)
  return {
    x: !edge.left && !edge.right && motion.amplitudeX > 0,
    y: !edge.top && !edge.bottom && motion.amplitudeY > 0,
  }
}

function displacements(mesh: MeshGradient, animation: AnimationSettings, clock: number): Vec2[] {
  const { motion, seed } = animation
  const radii = safeRadii(mesh)
  const t = timing(animation, motion.speed)
  return mesh.nodes.map((node, i) => {
    const { x, y } = node.position
    const reference = radii[i].reduce((sum, r) => sum + r, 0) / radii[i].filter((r) => r > 0).length || 0
    const free = freeAxes(mesh, motion, i)
    const canX = free.x && reference > 0
    const canY = free.y && reference > 0
    const d = {
      x: canX ? motion.amplitudeX * reference * channelNoise(seed, CHANNEL.x, i, x, y, clock, t, motion.correlation) : 0,
      y: canY ? motion.amplitudeY * reference * channelNoise(seed, CHANNEL.y, i, x, y, clock, t, motion.correlation) : 0,
    }
    // Lengden holdes mykt innenfor området i bevegelsens retning.
    const len = Math.hypot(d.x, d.y)
    if (len === 0) return d
    const k = softLimit(len, radiusInDirection(radii[i], Math.atan2(d.y, d.x)), 0.6) / len
    return { x: d.x * k, y: d.y * k }
  })
}

/** Myk frastøtning mellom naboer (også diagonalt), ett glatt steg. */
function repel(mesh: MeshGradient, positions: Vec2[], motion: AnimationSettings['motion']): Vec2[] {
  const strength = motion.repulsion
  if (strength <= 0) return positions
  const base = mesh.nodes.map((n) => n.position)
  const out = positions.map((p) => ({ ...p }))
  for (let i = 0; i < positions.length; i++) {
    const row = Math.floor(i / mesh.cols)
    const col = i % mesh.cols
    const free = freeAxes(mesh, motion, i)
    if (!free.x && !free.y) continue
    let fx = 0
    let fy = 0
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const r = row + dr
        const c = col + dc
        if ((dr === 0 && dc === 0) || r < 0 || r >= mesh.rows || c < 0 || c >= mesh.cols) continue
        const j = r * mesh.cols + c
        const rest = Math.hypot(base[j].x - base[i].x, base[j].y - base[i].y) * REPULSION_DISTANCE
        const dx = positions[i].x - positions[j].x
        const dy = positions[i].y - positions[j].y
        const d = Math.hypot(dx, dy)
        if (d >= rest || d === 0) continue
        // Kraften (rest − d)²/rest starter på null med stigning null: ingen rykk.
        const push = (strength * 0.5 * (rest - d) * (rest - d)) / rest
        fx += (dx / d) * push
        fy += (dy / d) * push
      }
    }
    if (free.x) out[i].x += fx
    if (free.y) out[i].y += fy
    out[i].x = Math.min(1, Math.max(0, out[i].x))
    out[i].y = Math.min(1, Math.max(0, out[i].y))
  }
  return out
}

function animatedPositions(mesh: MeshGradient, animation: AnimationSettings, clock: number) {
  const base = mesh.nodes.map((n) => n.position)
  const manual = mesh.nodes.map((n) => n.handles)
  const offsets = displacements(mesh, animation, clock)
  const build = (scale: number) => {
    const moved = base.map((p, i) => ({ x: p.x + offsets[i].x * scale, y: p.y + offsets[i].y * scale }))
    const positions = repel(mesh, moved, animation.motion)
    return { positions, handles: resolveHandles(mesh, positions, manual, base) }
  }
  const full = build(1)
  if (offsets.every((o) => o.x === 0 && o.y === 0) || isGeometryValid(mesh, full.positions, full.handles, CHECK_SEGMENTS)) {
    return { ...full, motionScale: 1 }
  }
  // Regel 5: største felles skalering som gir gyldig geometri (halvering).
  let lo = 0
  let hi = 1
  for (let k = 0; k < 12; k++) {
    const mid = (lo + hi) / 2
    const candidate = build(mid)
    if (isGeometryValid(mesh, candidate.positions, candidate.handles, CHECK_SEGMENTS)) lo = mid
    else hi = mid
  }
  return { ...build(lo), motionScale: lo }
}

/** Grunnfargen forskjøvet i lyshet, fargestyrke og tone, mettet mykt innenfor det gyldige området. */
function variedColor(base: Oklch, lightness: number, chroma: number, hue: number): Oklch {
  return {
    l: base.l + softOffset(lightness, 1 - base.l, base.l),
    c: base.c + softOffset(chroma, Math.max(0, MAX_CHROMA - base.c), base.c),
    h: normalizeHue(base.h + hue),
  }
}

/** Fargene i knutepunktene ved fargeklokken `clock`. */
export function animatedColors(mesh: MeshGradient, animation: AnimationSettings, clock: number): Oklch[] {
  const { color: settings, seed } = animation
  const t = timing(animation, settings.speed)
  return mesh.nodes.map((node, i) => {
    const row = Math.floor(i / mesh.cols)
    const col = i % mesh.cols
    const variation = nodeVariation(animation, row, col)
    if (variation.locked) return { ...node.color }
    const { hue: hueA, chroma: chromaA, lightness: lightA } = variation.values
    const { x, y } = node.position
    const noise = (channel: number, amplitude: number) =>
      amplitude > 0 ? amplitude * channelNoise(seed, channel, i, x, y, clock, t, settings.correlation) : 0
    return variedColor(node.color, noise(CHANNEL.l, lightA), noise(CHANNEL.c, chromaA), noise(CHANNEL.h, hueA))
  })
}

/**
 * Ytterpunktene for fargene: alle knutepunkter samtidig ved største avvik i
 * lyshet og fargestyrke, i alle fire kombinasjoner av retning. Støyen holder
 * seg innenfor ± avviket, så ingen farge i forløpet går lenger ut enn disse.
 */
export function animationColorExtremes(mesh: MeshGradient, animation: AnimationSettings): Oklch[][] {
  const signs = [-1, 1]
  return signs.flatMap((lightSign) =>
    signs.map((chromaSign) =>
      mesh.nodes.map((node, i) => {
        const variation = nodeVariation(animation, Math.floor(i / mesh.cols), i % mesh.cols)
        if (variation.locked) return { ...node.color }
        return variedColor(node.color, lightSign * variation.values.lightness, chromaSign * variation.values.chroma, 0)
      }),
    ),
  )
}

/** Den animerte gradientens bilde for gitte klokker. */
export function animatedFrame(mesh: MeshGradient, animation: AnimationSettings, clock: AnimationClock): MeshFrame {
  const geometry = animatedPositions(mesh, animation, clock.motion)
  return {
    rows: mesh.rows,
    cols: mesh.cols,
    positions: geometry.positions,
    handles: geometry.handles,
    colors: animatedColors(mesh, animation, clock.color),
    interpolation: mesh.interpolation,
    motionScale: geometry.motionScale,
  }
}

/** Gradientens bilde ved tidspunkt `t` sekunder. Statiske gradienter ser bort fra `t`. */
export function frameAt(doc: MeshGradientDocument, t: number): MeshFrame {
  return doc.animation ? animatedFrame(doc.mesh, doc.animation, clockAt(doc.animation, t)) : staticFrame(doc.mesh)
}

/**
 * Et bilde som statisk gradient: posisjoner og farger fra bildet. Håndtak som
 * var manuelle, lagres med sin faktiske verdi; de andre forblir automatiske og
 * blir dermed nøyaktig de samme.
 */
export function frameToMesh(frame: MeshFrame, source: MeshGradient): MeshGradient {
  return {
    rows: frame.rows,
    cols: frame.cols,
    interpolation: frame.interpolation,
    nodes: frame.positions.map((position, i) => ({
      position: { ...position },
      color: clampOklch(frame.colors[i]),
      handles: {
        u: source.nodes[i].handles.u ? { ...frame.handles[i].u } : null,
        v: source.nodes[i].handles.v ? { ...frame.handles[i].v } : null,
      },
    })),
  }
}
