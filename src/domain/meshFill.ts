/**
 * Mesh-gradienter som fyll (IMPLEMENTATION_PLAN.md § 14.2).
 *
 * En mesh-gradient er den tredje gradienttypen ved siden av lineær og radiær
 * (§ 14.1): et rutenett av fargede knutepunkter med Bézier-håndtak, statisk
 * eller animert. Selve matematikken – farger i OKLCH/OKLab, flatene,
 * gyldighetskontrollen, animasjonen – er motoren i `mesh/`, uendret fra den
 * godkjente prototypen. Her står det fyllet legger til: formen et fyll lagres
 * i, den ene kontrollen av den (for skjemaet, kommandoene, biblioteket,
 * importen og agentene), stillbildet som tegnes, og tekstfargen.
 */

import type { z } from 'zod'
import {
  isCanonicalAspectRatio,
  normalizeAspectRatio,
  rgbLuminance,
  rgbToHex,
  solidTextChoice,
  textChoiceForLuminance,
  type GradientTextChoice,
  type Rgb as GradientRgb,
} from './gradient'
import { animatedColors, animatedFrame, animationColorExtremes, clockAt, staticFrame, type AnimationClock, type MeshFrame } from './mesh/animation'
import { maxChromaInGamut, normalizeHue, oklchToHex, type Oklch } from './mesh/color'
import { isMeshValid } from './mesh/edit'
import {
  GRID_LIMITS,
  constrainPosition,
  createDocument,
  type AnimationSettings,
  type MeshGradient,
  type MeshGradientDocument,
  type NodeColorOverride,
  type Vec2,
} from './mesh/model'
import { animationSchema, meshSchema, parseDocument, serializeDocument } from './mesh/serialize'
import { buildColorGrid, sampleColor, shadeOklab } from './mesh/shading'
import { renderSoftware } from './mesh/software'

/** En mesh-gradient i et fyllfelt. */
export interface MeshFill {
  type: 'mesh'
  /** Rutenettet: rader, kolonner, knutepunkter (posisjon, OKLCH-farge, håndtak) og blandingsmåten. */
  mesh: MeshGradient
  /** `null` er en statisk gradient; ellers prototypens animasjonsregler. */
  animation: AnimationSettings | null
  /** Gradientflatens bredde/høyde, som i § 14.1: `null` følger objektets proporsjoner. */
  aspectRatio: number | null
}

export type MeshFillResult = { ok: true; value: MeshFill } | { ok: false; message: string }

/** Desimalene et tall i en lagret mesh-gradient har: langt under en piksel og en synlig fargeforskjell. */
const DECIMALS = 6
const FACTOR = 10 ** DECIMALS

function round(value: number): number {
  // `|| 0` gjør −0 til 0, så den lagrede formen er én.
  return Math.round(value * FACTOR) / FACTOR || 0
}

function roundVec({ x, y }: Vec2): Vec2 {
  return { x: round(x), y: round(y) }
}

/** Tonen i [0, 360) med den lagrede presisjonen. */
function canonicalHue(h: number): number {
  const hue = round(normalizeHue(h))
  return hue >= 360 ? 0 : hue
}

/**
 * Den største fargestyrken fargen kan lagres med og fortsatt vises som den er
 * (sRGB). Lysheten og tonen tas med den lagrede presisjonen, og styrken
 * rundes ned, så avrundingen ved lagring aldri skyver den utenfor igjen.
 */
export function displayableChroma(color: Oklch): number {
  return Math.floor(maxChromaInGamut(round(color.l), canonicalHue(color.h), 'srgb') * FACTOR) / FACTOR
}

const ISSUE_TEXT: Record<string, (issue: z.core.$ZodIssue) => string> = {
  too_small: (issue) => `må være minst ${(issue as { minimum?: unknown }).minimum}`,
  too_big: (issue) => `kan være høyst ${(issue as { maximum?: unknown }).maximum}`,
  invalid_type: (issue) => `må være ${expectedText((issue as { expected?: string }).expected)}`,
  // En nøkkel i en tabell (punktreglene): meldingen fra nøkkelens egen kontroll.
  invalid_key: (issue) => (issue as { issues?: readonly z.core.$ZodIssue[] }).issues?.[0]?.message ?? issue.message,
}

function expectedText(expected: string | undefined): string {
  switch (expected) {
    case 'number':
      return 'et tall'
    case 'int':
      return 'et heltall'
    case 'boolean':
      return 'sann eller usann'
    case 'object':
      return 'et objekt'
    case 'array':
      return 'en liste'
    case 'string':
      return 'tekst'
    default:
      return 'en gyldig verdi'
  }
}

/** En forståelig melding for det første som er galt, med hvor det er. */
function issueMessage(prefix: string, issues: readonly z.core.$ZodIssue[]): string {
  const issue = issues[0]
  const where = [prefix, ...issue.path.map(String)].filter(Boolean).join('.')
  const text = ISSUE_TEXT[issue.code]?.(issue) ?? issue.message
  return `Ugyldig mesh-gradient (${where}): ${text}.`
}

type ParsedMesh = z.output<typeof meshSchema>
type ParsedAnimation = z.output<typeof animationSchema>

function canonicalMesh(mesh: ParsedMesh): MeshGradient {
  return {
    rows: mesh.rows,
    cols: mesh.cols,
    nodes: mesh.nodes.map((node, i) => ({
      position: constrainPosition(mesh, Math.floor(i / mesh.cols), i % mesh.cols, roundVec(node.position)),
      color: { l: round(node.color.l), c: round(node.color.c), h: canonicalHue(node.color.h) },
      handles: {
        u: node.handles.u ? roundVec(node.handles.u) : null,
        v: node.handles.v ? roundVec(node.handles.v) : null,
      },
    })),
    interpolation: mesh.interpolation,
  }
}

function canonicalOverride(rule: NodeColorOverride): NodeColorOverride {
  const out: NodeColorOverride = {}
  if (rule.locked !== undefined) out.locked = rule.locked
  for (const field of ['hue', 'chroma', 'lightness'] as const) {
    if (rule[field] !== undefined) out[field] = round(rule[field])
  }
  return out
}

function canonicalAnimation(animation: ParsedAnimation): AnimationSettings {
  const { motion, color, loop } = animation
  return {
    seed: animation.seed,
    motion: {
      amplitudeX: round(motion.amplitudeX),
      amplitudeY: round(motion.amplitudeY),
      speed: round(motion.speed),
      correlation: round(motion.correlation),
      repulsion: round(motion.repulsion),
    },
    color: {
      hue: round(color.hue),
      chroma: round(color.chroma),
      lightness: round(color.lightness),
      speed: round(color.speed),
      correlation: round(color.correlation),
    },
    loop: { enabled: loop.enabled, duration: round(loop.duration) },
    overrides: Object.fromEntries(
      Object.entries(animation.overrides).map(([key, rule]) => [key, canonicalOverride(rule)]),
    ),
  }
}

/**
 * En mesh-gradient fra et menneske, en agent, et bibliotek eller en import, i
 * sin ene lagrede form – eller en forståelig melding om hva som er galt.
 *
 * Formen kontrolleres med motorens egne skjemaer (de samme som prototypens
 * JSON-lesing), og bare utelatte valgfrie felt får standardverdier
 * (blandingsmåte, håndtak, animasjonsparametere, proporsjonene). Den lagrede
 * formen har tonen i [0, 360), kantpunktene på kanten og tall med høyst seks
 * desimaler. Til slutt kontrolleres geometrien: en definisjon med vrengte eller
 * kryssende flater avvises, den rettes aldri stilltiende.
 */
export function normalizeMeshFill(input: unknown): MeshFillResult {
  const refuse = (message: string): MeshFillResult => ({ ok: false, message })
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    return refuse('En mesh-gradient må være et objekt.')
  const raw = input as { type?: unknown; mesh?: unknown; animation?: unknown; aspectRatio?: unknown }
  if (raw.type !== 'mesh') return refuse('En mesh-gradient har typen «mesh».')
  const mesh = meshSchema.safeParse(raw.mesh)
  if (!mesh.success) return refuse(issueMessage('mesh', mesh.error.issues))
  let animation: AnimationSettings | null = null
  if (raw.animation !== undefined && raw.animation !== null) {
    const parsed = animationSchema.safeParse(raw.animation)
    if (!parsed.success) return refuse(issueMessage('animation', parsed.error.issues))
    animation = canonicalAnimation(parsed.data)
  }
  const { rows, cols } = mesh.data
  if (animation && (rows > GRID_LIMITS.animated.max || cols > GRID_LIMITS.animated.max))
    return refuse(
      `En animert mesh-gradient kan ha høyst ${GRID_LIMITS.animated.max} × ${GRID_LIMITS.animated.max} knutepunkter.`,
    )
  if (animation) {
    for (const key of Object.keys(animation.overrides)) {
      const [row, col] = key.split(':').map(Number)
      if (row >= rows || col >= cols)
        return refuse(`Punktregelen «${key}» gjelder et knutepunkt som ikke finnes i et ${rows} × ${cols}-rutenett.`)
    }
  }
  const aspect = normalizeAspectRatio(raw.aspectRatio)
  if (!aspect.ok) return refuse(aspect.message)
  const value: MeshFill = { type: 'mesh', mesh: canonicalMesh(mesh.data), animation, aspectRatio: aspect.value }
  if (!isMeshValid(value.mesh))
    return refuse('Geometrien i mesh-gradienten har vrengte eller kryssende flater.')
  return { ok: true, value }
}

/**
 * JSON med nøklene i fast rekkefølge, uten felt som er `undefined`: den samme
 * teksten for den samme definisjonen, også når den har vært gjennom et lager
 * (JSONB) som stokker nøklene. Nøkkel for hurtiglagrene og for sammenligning.
 */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/**
 * Et lite, avgrenset hurtiglager: det som er brukt lengst siden, går ut når
 * det er fullt – i antall, og med `weight` også i samlet størrelse.
 */
export class BoundedCache<V> {
  private readonly entries = new Map<string, V>()
  private total = 0

  constructor(
    private readonly options: {
      maxEntries: number
      maxWeight?: number
      weight?: (value: V) => number
      onEvict?: (value: V) => void
    },
  ) {}

  get(key: string): V | undefined {
    const value = this.entries.get(key)
    if (value !== undefined) {
      // Sist brukt bakerst, så det som brukes, blir værende.
      this.entries.delete(key)
      this.entries.set(key, value)
    }
    return value
  }

  set(key: string, value: V): void {
    const previous = this.entries.get(key)
    if (previous !== undefined) this.remove(key, previous)
    this.entries.set(key, value)
    this.total += this.options.weight?.(value) ?? 0
    const maxWeight = this.options.maxWeight ?? Infinity
    // Den nyeste blir alltid værende, også når den alene er større enn grensen.
    while (this.entries.size > 1 && (this.entries.size > this.options.maxEntries || this.total > maxWeight)) {
      const [oldest, evicted] = this.entries.entries().next().value as [string, V]
      this.remove(oldest, evicted)
    }
  }

  private remove(key: string, value: V): void {
    this.entries.delete(key)
    this.total -= this.options.weight?.(value) ?? 0
    this.options.onEvict?.(value)
  }

  get size(): number {
    return this.entries.size
  }

  /** Samlet størrelse etter `weight`. */
  get weight(): number {
    return this.total
  }

  clear(): void {
    for (const [key, value] of [...this.entries]) this.remove(key, value)
  }
}

const refusals = new BoundedCache<string | false>({ maxEntries: 256 })

/**
 * Hva som er galt med en lagret mesh-gradient, eller `null`. Kravet er den
 * ene formen `normalizeMeshFill` gir: alt den ville endret (en tone utenfor
 * 0–360, et tall med flere desimaler, et ukjent felt), avvises, så hver
 * definisjon har én skrivemåte – som § 14.1 krever av de andre gradientene.
 */
export function meshFillRefusal(fill: unknown): string | null {
  const key = stableJson(fill)
  const cached = refusals.get(key)
  if (cached !== undefined) return cached || null
  const normalized = normalizeMeshFill(fill)
  const refusal = !normalized.ok
    ? normalized.message
    : stableJson(normalized.value) === key
      ? null
      : 'En mesh-gradient må stå i sin normaliserte form: tone fra 0 til 360, kantpunkter på kanten og tall med høyst seks desimaler.'
  refusals.set(key, refusal ?? false)
  return refusal
}

/** Om en ukjent verdi er en gyldig, normalisert mesh-gradient. Kaster aldri. */
export function isValidMeshFill(value: unknown): value is MeshFill {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'mesh' &&
    meshFillRefusal(value) === null
  )
}

/**
 * Om en mesh-gradient står et sted i verdien (for eksempel en hel
 * presentasjon), uansett hvor. Billig sammenlignet med å bygge noe av den, og
 * heller for raus enn for streng: det som spør, slipper da å vite hvor fyll
 * kan stå.
 */
export function mentionsMeshFill(value: unknown): boolean {
  const pending: unknown[] = [value]
  while (pending.length > 0) {
    const next = pending.pop()
    if (typeof next !== 'object' || next === null) continue
    if ((next as { type?: unknown }).type === 'mesh') return true
    for (const child of Object.values(next)) if (typeof child === 'object' && child !== null) pending.push(child)
  }
  return false
}

/** Om proporsjonene i et fyll står i sin lagrede form (brukt av skjemaet). */
export const isCanonicalMeshAspect = isCanonicalAspectRatio

/* ------------------------------------------------------------------ *
 * Prototypens JSON-format
 * ------------------------------------------------------------------ */

/**
 * En definisjon i prototypens JSON-format (`format: "slaids-mesh-gradient"`)
 * som fyll, med objektets proporsjoner. Navnet hører til biblioteket, ikke
 * fyllet, og kommer med ved siden av.
 */
export function meshFillFromDocument(input: unknown): (MeshFillResult & { ok: true; name: string }) | { ok: false; message: string } {
  const parsed = parseDocument(input)
  if (!parsed.ok) return { ok: false, message: parsed.error }
  const result = normalizeMeshFill({
    type: 'mesh',
    mesh: parsed.document.mesh,
    animation: parsed.document.animation,
    aspectRatio: null,
  })
  return result.ok ? { ...result, name: parsed.document.name } : result
}

/** Fyllet som en definisjon i prototypens JSON-format, med navn. */
export function meshFillToDocument(fill: MeshFill, name: string): MeshGradientDocument {
  return createDocument(name, structuredClone(fill.mesh), structuredClone(fill.animation))
}

/** Fyllet som tekst i prototypens JSON-format, slik det lastes ned og kopieres. */
export function meshFillJson(fill: MeshFill, name: string): string {
  return serializeDocument(meshFillToDocument(fill, name))
}

/** Et filnavn for definisjonen: navnet uten tegn som skaper trøbbel i filsystemer. */
export function meshFillFileName(name: string): string {
  const safe = name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return `${safe || 'mesh-gradient'}.json`
}

/* ------------------------------------------------------------------ *
 * Stillbildet
 * ------------------------------------------------------------------ */

const stills = new WeakMap<MeshFill, MeshFrame>()

/**
 * Bildet som tegnes der gradienten står stille: den statiske gradienten selv,
 * eller den animerte i tidspunkt t = 0. Samme definisjon gir alltid samme
 * bilde, uansett når det tegnes – så en eksport er den samme hver gang.
 */
export function meshStillFrame(fill: MeshFill): MeshFrame {
  let frame = stills.get(fill)
  if (!frame) {
    frame = fill.animation
      ? animatedFrame(fill.mesh, fill.animation, clockAt(fill.animation, 0))
      : staticFrame(fill.mesh)
    stills.set(fill, frame)
  }
  return frame
}

/** Bildet av fyllet ved klokkene `clock`: stillbildet for en statisk gradient og ved begynnelsen. */
export function meshFrameAt(fill: MeshFill, clock: AnimationClock): MeshFrame {
  if (!fill.animation || (clock.motion === 0 && clock.color === 0)) return meshStillFrame(fill)
  return animatedFrame(fill.mesh, fill.animation, clock)
}

/* ------------------------------------------------------------------ *
 * Tekstfarge og kontrast
 * ------------------------------------------------------------------ */

/** Prøver per rute og retning i det første, jevne søket etter mørkeste og lyseste farge. */
const CONTRAST_SAMPLES_PER_PATCH = 24
/** Hvor mange ganger søket forfines rundt den mørkeste og den lyseste prøven. */
const CONTRAST_REFINEMENTS = 4

type Probe = (u: number, v: number) => number

/** Finjusterer et ytterpunkt (min eller maks) i et lite rutenett rundt det, med halvert steg hver gang. */
function refine(probe: Probe, start: { u: number; v: number; value: number }, step: number, bounds: { u: number; v: number }, better: (a: number, b: number) => boolean) {
  let best = start
  let size = step
  for (let round = 0; round < CONTRAST_REFINEMENTS; round++) {
    const center = best
    for (let j = -2; j <= 2; j++) {
      for (let i = -2; i <= 2; i++) {
        const u = Math.min(bounds.u, Math.max(0, center.u + (i * size) / 2))
        const v = Math.min(bounds.v, Math.max(0, center.v + (j * size) / 2))
        const value = probe(u, v)
        if (better(value, best.value)) best = { u, v, value }
      }
    }
    size /= 2
  }
  return best.value
}

/**
 * Laveste og høyeste luminans på hele den tegnede flaten.
 *
 * Geometrien dekker flaten nøyaktig én gang (det er det gyldighetskontrollen
 * sikrer), og fargen i et punkt avhenger bare av rutenettsparametrene (U, V).
 * Fargene på flaten er derfor nøyaktig fargene i parameterområdet, uansett hvor
 * punktene og håndtakene står. Søket prøver tett i parameterområdet, med den
 * samme blandingen i OKLab og kartleggingen inn i sRGB som tegnes, og forfiner
 * rundt den mørkeste og den lyseste prøven. En tett tilnærming, ikke en
 * matematisk garanti.
 */
export function meshLuminanceRange(frame: Pick<MeshFrame, 'rows' | 'cols' | 'colors' | 'interpolation'>): { min: number; max: number } {
  const grid = buildColorGrid(frame.rows, frame.cols, frame.colors)
  const probe: Probe = (u, v) => {
    const [r, g, b] = shadeOklab(sampleColor(grid, u, v, frame.interpolation), 'srgb')
    return rgbLuminance({ r: r * 255, g: g * 255, b: b * 255 })
  }
  const bounds = { u: frame.cols - 1, v: frame.rows - 1 }
  const stepsU = bounds.u * CONTRAST_SAMPLES_PER_PATCH
  const stepsV = bounds.v * CONTRAST_SAMPLES_PER_PATCH
  let low = { u: 0, v: 0, value: Infinity }
  let high = { u: 0, v: 0, value: -Infinity }
  for (let j = 0; j <= stepsV; j++) {
    for (let i = 0; i <= stepsU; i++) {
      const u = (i / stepsU) * bounds.u
      const v = (j / stepsV) * bounds.v
      const value = probe(u, v)
      if (value < low.value) low = { u, v, value }
      if (value > high.value) high = { u, v, value }
    }
  }
  const step = 1 / CONTRAST_SAMPLES_PER_PATCH
  return {
    min: refine(probe, low, step, bounds, (a, b) => a < b),
    max: refine(probe, high, step, bounds, (a, b) => a > b),
  }
}

const textChoices = new BoundedCache<GradientTextChoice>({ maxEntries: 256 })

/** Hvor mange tidspunkter i forløpet tekstfargen til en animert gradient prøves mot. */
const CONTRAST_TIME_SAMPLES = 24
/** Tidsrommet som prøves når forløpet ikke går i løkke, i sekunder. */
const CONTRAST_TIME_WINDOW = 120

/**
 * Fargesettene tekstfargen til en animert gradient velges mot (§ 14.2,
 * etappe 3): stillbilder jevnt over hele løkken (eller et langt tidsrom når
 * forløpet ikke går i løkke), og ytterpunktene der alle knutepunkter samtidig
 * har største avvik i lyshet og fargestyrke. Fargene i en flate avhenger bare
 * av knutepunktenes farger, ikke av hvor de står, så bevegelsen spiller ingen
 * rolle.
 */
export function meshContrastColorSets(fill: MeshFill): Oklch[][] {
  const { mesh, animation } = fill
  if (!animation) return [meshStillFrame(fill).colors]
  const duration = animation.loop.enabled ? animation.loop.duration : CONTRAST_TIME_WINDOW
  const times = Array.from({ length: CONTRAST_TIME_SAMPLES }, (_, k) => (k * duration) / CONTRAST_TIME_SAMPLES)
  return [
    ...times.map((t) => animatedColors(mesh, animation, clockAt(animation, t).color)),
    ...animationColorExtremes(mesh, animation),
  ]
}

/**
 * Svart eller hvit tekst på en mesh-gradient: den som har høyest laveste
 * kontrast mot hele den interpolerte flaten – samme regel som for de andre
 * gradientene (`textChoiceForLuminance`). En flate med bare én farge følger
 * regelen for ensfargede bakgrunner. For en animert gradient regnes den mot
 * alle fargesettene i `meshContrastColorSets`, så den er en funksjon av
 * definisjonen alene og aldri skifter under avspilling.
 */
export function meshTextChoice(fill: MeshFill): GradientTextChoice {
  const key = stableJson(fill)
  const cached = textChoices.get(key)
  if (cached) return cached
  const sets = meshContrastColorSets(fill)
  const first = sets[0][0]
  const uniform = sets.every((colors) => colors.every((c) => c.l === first.l && c.c === first.c && c.h === first.h))
  const choice = uniform ? solidTextChoice(oklchToHex(first)) : textChoiceForLuminance(meshLuminanceRangeOf(fill, sets))
  textChoices.set(key, choice)
  return choice
}

/** Det mørkeste og det lyseste over alle fargesettene. */
function meshLuminanceRangeOf(fill: MeshFill, sets: readonly Oklch[][]): { min: number; max: number } {
  const { rows, cols, interpolation } = fill.mesh
  return sets
    .map((colors) => meshLuminanceRange({ rows, cols, colors, interpolation }))
    .reduce((all, range) => ({ min: Math.min(all.min, range.min), max: Math.max(all.max, range.max) }))
}

/** Prøver per celle og akse i `meshSampleColors`. */
const SAMPLES_PER_CELL = 3
const sampleSets = new BoundedCache<GradientRgb[]>({ maxEntries: 256 })

/**
 * Fargeprøver jevnt over hele flaten, i hvert av fargesettene
 * `meshContrastColorSets` gir – også et animert forløp og dets ytterpunkter.
 * Grunnlaget for kontrasten mot en gjennomsiktig kortflate (§ 14.3), der
 * fargene blandes med det som ligger bak og derfor trengs, ikke bare
 * luminansen. Fargene avhenger bare av knutepunktenes farger, så prøvene tas i
 * flatens egne parametre uten å tegne den.
 */
export function meshSampleColors(fill: MeshFill): GradientRgb[] {
  const key = stableJson(fill)
  const cached = sampleSets.get(key)
  if (cached) return cached
  const { rows, cols, interpolation } = fill.mesh
  const steps = (cells: number) => Math.max(1, (cells - 1) * SAMPLES_PER_CELL)
  const samples: GradientRgb[] = []
  for (const colors of meshContrastColorSets(fill)) {
    const grid = buildColorGrid(rows, cols, colors)
    for (let j = 0; j <= steps(rows); j++) {
      for (let i = 0; i <= steps(cols); i++) {
        const u = ((cols - 1) * i) / steps(cols)
        const v = ((rows - 1) * j) / steps(rows)
        const [r, g, b] = shadeOklab(sampleColor(grid, u, v, interpolation), 'srgb')
        samples.push({ r: r * 255, g: g * 255, b: b * 255 })
      }
    }
  }
  sampleSets.set(key, samples)
  return samples
}

/** Sidelengden i det lille bildet snittfargen regnes av. */
const AVERAGE_SIDE = 32
const averages = new BoundedCache<string>({ maxEntries: 256 })

/**
 * Én farge for hele gradienten, der bare én farge kan brukes (miniappenes
 * fargevariabler, grunnfargen under et rasterbilde): snittet av stillbildet
 * over flaten, i sRGB – som for de andre gradientene.
 */
export function meshAverageColor(fill: MeshFill): string {
  const key = stableJson(fill)
  const cached = averages.get(key)
  if (cached) return cached
  const { pixels } = renderSoftware(meshStillFrame(fill), AVERAGE_SIDE, AVERAGE_SIDE)
  let r = 0
  let g = 0
  let b = 0
  const count = AVERAGE_SIDE * AVERAGE_SIDE
  for (let i = 0; i < count; i++) {
    r += pixels[i * 4]
    g += pixels[i * 4 + 1]
    b += pixels[i * 4 + 2]
  }
  const hex = rgbToHex({ r: r / count, g: g / count, b: b / count })
  averages.set(key, hex)
  return hex
}
