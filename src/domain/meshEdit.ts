/**
 * Hva hver handling i mesh-editoren gjør med et fyll (§ 14.2, etappe 2 og 3).
 *
 * Rene funksjoner over `MeshFill`, som `gradientEdit.ts` er det for de andre
 * gradientene: editoren avgjør bare hvordan en handling tas (et drag, et
 * felt, en knapp), her står hva den gjør. Geometrien endres med motorens egne
 * funksjoner (`domain/mesh/edit.ts`), som aldri lar flaten folde seg. Hvert
 * resultat er i den ene lagrede formen (`normalizeMeshFill`); en endring som
 * ikke lar seg lagre, gir fyllet tilbake uendret, så den ikke blir et
 * angresteg.
 */

import {
  GRID_LIMITS,
  animatedFrame,
  clampOklch,
  createMesh,
  defaultAnimation,
  frameToMesh,
  hexToOklch,
  moveNode,
  overrideKey,
  remapOverrides,
  resetGeometry,
  resetHandles,
  resizeGrid,
  setHandle,
  setNodeColor,
  type AnimationClock,
  type AnimationSettings,
  type ColorInterpolation,
  type HandleAxis,
  type NodeColorOverride,
  type MeshGradient,
  type Oklch,
  type Vec2,
} from './mesh'
import { MAX_GRADIENT_ASPECT_RATIO, MIN_GRADIENT_ASPECT_RATIO } from './gradient'
import { fillBaseColor, type Fill } from './fill'
import { displayableChroma, normalizeMeshFill, type MeshFill } from './meshFill'

/** Fyllet med et nytt rutenett, i sin lagrede form – eller uendret når det ikke kan lagres. */
function withMesh(fill: MeshFill, mesh: MeshGradient, animation = fill.animation): MeshFill {
  if (mesh === fill.mesh && animation === fill.animation) return fill
  const result = normalizeMeshFill({ ...fill, mesh, animation })
  return result.ok ? result.value : fill
}

/** Hvor mange rader og kolonner fyllet kan ha: færre når det er animert. */
export function meshGridLimits(fill: MeshFill): { min: number; max: number } {
  return fill.animation ? GRID_LIMITS.animated : GRID_LIMITS.static
}

/** Flytt et knutepunkt mot `target` (flatens enheter), så langt det går uten at flaten folder seg. */
export function moveMeshNode(fill: MeshFill, index: number, target: Vec2): MeshFill {
  return withMesh(fill, moveNode(fill.mesh, index, target))
}

/** Hvor langt en piltast flytter et knutepunkt: én prosent av flaten. */
export const MESH_NUDGE = 0.01

/** Flytt et knutepunkt med tastaturet: `dx`, `dy` i flatens enheter. */
export function nudgeMeshNode(fill: MeshFill, index: number, dx: number, dy: number): MeshFill {
  const { x, y } = fill.mesh.nodes[index].position
  return moveMeshNode(fill, index, { x: x + dx, y: y + dy })
}

/**
 * Sett et håndtak slik at enden ligger i `end` (flatens enheter). `sign` sier
 * hvilken vei håndtaket peker langs aksen; det motsatte speiles som før.
 */
export function setMeshHandleEnd(fill: MeshFill, index: number, axis: HandleAxis, sign: 1 | -1, end: Vec2): MeshFill {
  const node = fill.mesh.nodes[index].position
  return withMesh(fill, setHandle(fill.mesh, index, axis, { x: (end.x - node.x) * sign, y: (end.y - node.y) * sign }))
}

/** Gjør håndtakene i et knutepunkt automatiske igjen. */
export function resetMeshHandles(fill: MeshFill, index: number): MeshFill {
  return withMesh(fill, resetHandles(fill.mesh, index))
}

/** Om knutepunktet har håndtak som er justert for hånd. */
export function hasManualHandles(fill: MeshFill, index: number): boolean {
  const { handles } = fill.mesh.nodes[index]
  return handles.u !== null || handles.v !== null
}

export function setMeshNodeColor(fill: MeshFill, index: number, color: Oklch): MeshFill {
  return withMesh(fill, setNodeColor(fill.mesh, index, clampOklch(color)))
}

/** Rett ut rutenettet: punktene på jevne plasser, automatiske håndtak, fargene beholdes. */
export function resetMeshGeometry(fill: MeshFill): MeshFill {
  return withMesh(fill, resetGeometry(fill.mesh))
}

export function setMeshInterpolation(fill: MeshFill, interpolation: ColorInterpolation): MeshFill {
  return withMesh(fill, { ...fill.mesh, interpolation })
}

/**
 * Nytt antall rader og kolonner, innenfor grensene. Fargene og formen bevares
 * så godt det lar seg gjøre (`resizeGrid`), og punktreglene i en animasjon
 * følger med der punktet finnes også etterpå; `dropped` er antallet som falt
 * bort.
 */
export function resizeMesh(fill: MeshFill, rows: number, cols: number): { fill: MeshFill; dropped: number } {
  const { min, max } = meshGridLimits(fill)
  const r = Math.round(Math.min(max, Math.max(min, rows)))
  const c = Math.round(Math.min(max, Math.max(min, cols)))
  const mesh = resizeGrid(fill.mesh, r, c)
  if (!fill.animation) return { fill: withMesh(fill, mesh), dropped: 0 }
  const { overrides, dropped } = remapOverrides(fill.animation.overrides, fill.mesh, mesh)
  const next = withMesh(fill, mesh, { ...fill.animation, overrides })
  return { fill: next, dropped: next === fill ? 0 : dropped }
}

/** Proporsjonene: `null` følger objektet, ellers et tall innenfor grensene fra § 14.1. */
export function setMeshAspectRatio(fill: MeshFill, aspectRatio: number | null): MeshFill {
  if (aspectRatio !== null && !Number.isFinite(aspectRatio)) return fill
  const ratio =
    aspectRatio === null
      ? null
      : Math.min(MAX_GRADIENT_ASPECT_RATIO, Math.max(MIN_GRADIENT_ASPECT_RATIO, aspectRatio))
  if (ratio === fill.aspectRatio) return fill
  const result = normalizeMeshFill({ ...fill, aspectRatio: ratio })
  return result.ok ? result.value : fill
}

/** Hvor mye lysere og mørkere hjørnene i en ny mesh-gradient er enn fargen den begynner fra. */
const STARTING_LIGHTNESS = 0.09
/** Hvor langt fargetonen dreier fra venstre til høyre. */
const STARTING_HUE_TURN = 40

/**
 * Mesh-gradienten «Ny» begynner med: et 3 × 3-rutenett rundt fyllets
 * representative farge – lysere i øvre venstre og mørkere i nedre høyre
 * hjørne, med tonen litt dreid på tvers –, så den nye begynner der fyllet var
 * og bare får liv. Også når fyllet alt er en mesh-gradient, er den nye en ny
 * definisjon, ikke den samme åpnet på nytt.
 */
export function startingMesh(fill: Fill): MeshFill {
  const base = hexToOklch(fillBaseColor(fill)) ?? { l: 0.5, c: 0.1, h: 250 }
  const size = GRID_LIMITS.default
  const mesh = createMesh(size, size, (row, col) => {
    const along = (row + col) / (2 * (size - 1)) - 0.5
    const color = clampOklch({
      l: base.l - 2 * STARTING_LIGHTNESS * along,
      c: base.c,
      h: base.h + STARTING_HUE_TURN * (col / (size - 1) - 0.5),
    })
    // Innenfor det skjermen kan vise, så den nye gradienten ser ut som den er.
    return { ...color, c: Math.min(color.c, displayableChroma(color)) }
  })
  const result = normalizeMeshFill({ type: 'mesh', mesh, animation: null, aspectRatio: null })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

/**
 * «Animer» (etappe 3): en statisk gradient blir animert med prototypens
 * standardinnstillinger og forløpet `seed`. Animasjonen tillater færre
 * punkter enn en statisk gradient, så et større rutenett forenkles
 * (`resizeGrid`, som bevarer fargene og formen så godt det lar seg gjøre);
 * `simplified` sier om det skjedde.
 */
export function animateMesh(fill: MeshFill, seed: number): { fill: MeshFill; simplified: boolean } {
  if (fill.animation) return { fill, simplified: false }
  const { max } = GRID_LIMITS.animated
  const simplified = fill.mesh.rows > max || fill.mesh.cols > max
  const mesh = simplified ? resizeGrid(fill.mesh, Math.min(max, fill.mesh.rows), Math.min(max, fill.mesh.cols)) : fill.mesh
  const next = withMesh(fill, mesh, defaultAnimation(seed))
  return { fill: next, simplified: simplified && next !== fill }
}

/**
 * «Frys» (etappe 3): bildet ved klokkene `clock` som en statisk gradient –
 * posisjonene og fargene der, og håndtakene som var justert for hånd, med sin
 * faktiske verdi (`frameToMesh`).
 */
export function freezeMesh(fill: MeshFill, clock: AnimationClock): MeshFill {
  if (!fill.animation) return fill
  const frame = animatedFrame(fill.mesh, fill.animation, clock)
  return withMesh(fill, frameToMesh(frame, fill.mesh), null)
}

/** Endre animasjonens innstillinger. En statisk gradient forblir statisk. */
export function setMeshAnimation(fill: MeshFill, update: (animation: AnimationSettings) => AnimationSettings): MeshFill {
  return fill.animation ? withMesh(fill, fill.mesh, update(fill.animation)) : fill
}

/**
 * Endre et knutepunkts egne fargeregler i en animasjon (etappe 3): «Lås
 * fargen» og egen variasjon i fargetone, fargestyrke og lyshet. Et felt som
 * tas bort (`undefined`), følger igjen fellesinnstillingene, og et punkt uten
 * regler står ikke i definisjonen. En statisk gradient har ingen regler.
 */
export function setMeshNodeRule(fill: MeshFill, index: number, update: (rule: NodeColorOverride) => NodeColorOverride): MeshFill {
  if (!fill.animation) return fill
  const key = overrideKey(Math.floor(index / fill.mesh.cols), index % fill.mesh.cols)
  const rule = Object.fromEntries(
    Object.entries(update(fill.animation.overrides[key] ?? {})).filter(([, value]) => value !== undefined && value !== false),
  ) as NodeColorOverride
  const overrides = { ...fill.animation.overrides }
  if (Object.keys(rule).length > 0) overrides[key] = rule
  else delete overrides[key]
  return withMesh(fill, fill.mesh, { ...fill.animation, overrides })
}
