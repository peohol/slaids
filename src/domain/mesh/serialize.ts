/**
 * JSON-formatet for gradientdefinisjoner.
 *
 * Lesingen er streng på form og typer, men tilgivende der det er trygt: et
 * kantpunkt som ligger litt utenfor kanten, trekkes inn på den, og manglende
 * valgfrie felt får standardverdier. En definisjon som gir vrengt geometri,
 * avvises.
 */

import { z } from 'zod'
import { MAX_CHROMA, normalizeHue } from './color'
import { isMeshValid } from './edit'
import {
  FORMAT_ID,
  FORMAT_VERSION,
  GRID_LIMITS,
  LOOP_DURATION_LIMITS,
  MAX_CHROMA_VARIATION,
  MAX_HUE_VARIATION,
  MAX_LIGHTNESS_VARIATION,
  MAX_NAME_LENGTH,
  MAX_SPEED,
  constrainPosition,
  defaultAnimation,
  type MeshGradientDocument,
} from './model'

const unit = z.number().finite().min(0).max(1)
const gridSize = z.number().int().min(GRID_LIMITS.static.min).max(GRID_LIMITS.static.max)
const defaults = defaultAnimation()

/**
 * Skjemaene for rutenettet og animasjonen, bygd med `object` på hvert nivå.
 * Beskrivelsene (`describe`) er dokumentasjonen agentenes verktøyskjema viser
 * (§ 14.2).
 */
function definitionSchemas(object: typeof z.object) {
  const vec2 = object({ x: z.number().finite(), y: z.number().finite() })

  const colorSchema = object({
    l: unit.describe('Lyshet, 0 (svart) til 1 (hvit).'),
    c: z.number().finite().min(0).max(MAX_CHROMA).describe(`Fargestyrke (OKLCH-chroma), 0 (grå) til ${MAX_CHROMA}.`),
    h: z.number().finite().describe('Fargetone i grader (0 rød, 90 gul, 145 grønn, 260 blå).'),
  })
    .describe('Fargen i OKLCH. En styrke skjermen ikke kan vise, tegnes med den sterkeste den kan.')

  const nodeSchema = object({
    position: object({ x: unit, y: unit })
      .describe('Plasseringen på flaten: (0, 0) er øvre venstre hjørne, (1, 1) nedre høyre. Punktene langs kanten ligger på kanten.'),
    color: colorSchema,
    handles: object({ u: vec2.nullable().default(null), v: vec2.nullable().default(null) })
      .default({ u: null, v: null })
      .describe('Bézier-håndtakene som forskyvning fra punktet, `u` mot neste kolonne og `v` mot neste rad. `null` eller utelatt: automatiske, som er det vanlige.'),
  })

  const meshSchema = object({
    rows: gridSize.describe(`Rader med knutepunkter, ${GRID_LIMITS.static.min}–${GRID_LIMITS.static.max} (animert høyst ${GRID_LIMITS.animated.max}).`),
    cols: gridSize.describe(`Kolonner med knutepunkter, ${GRID_LIMITS.static.min}–${GRID_LIMITS.static.max} (animert høyst ${GRID_LIMITS.animated.max}).`),
    nodes: z.array(nodeSchema).describe('Knutepunktene radvis, `rows × cols` av dem: indeks = rad × kolonner + kolonne.'),
    interpolation: z
      .enum(['smooth', 'linear'])
      .default('smooth')
      .describe('`smooth` (vanlig): myke overganger uten synlige skjøter. `linear`: rett blanding innenfor hver flate.'),
  })
    .refine((m) => m.nodes.length === m.rows * m.cols, { message: 'Antall knutepunkter stemmer ikke med rader × kolonner.' })

  const animationSchema = object({
    seed: z.number().int().min(0).max(0xffffffff).describe('Startverdien for forløpet: et annet tall gir en annen variasjon med de samme innstillingene.'),
    motion: object({
      amplitudeX: unit.default(defaults.motion.amplitudeX),
      amplitudeY: unit.default(defaults.motion.amplitudeY),
      speed: z.number().finite().min(0).max(MAX_SPEED).default(defaults.motion.speed),
      correlation: unit.default(defaults.motion.correlation),
      repulsion: unit.default(defaults.motion.repulsion),
    }).describe(`Bevegelsen av punktene. \`amplitudeX\`/\`amplitudeY\`: 0–1 av punktets trygge område; \`speed\`: 0 står stille, 1 rolig, høyst ${MAX_SPEED}; \`correlation\`: hvor likt naboene beveger seg; \`repulsion\`: avstand mellom naboer.`),
    color: object({
      hue: z.number().finite().min(0).max(MAX_HUE_VARIATION).default(defaults.color.hue),
      chroma: z.number().finite().min(0).max(MAX_CHROMA_VARIATION).default(defaults.color.chroma),
      lightness: z.number().finite().min(0).max(MAX_LIGHTNESS_VARIATION).default(defaults.color.lightness),
      speed: z.number().finite().min(0).max(MAX_SPEED).default(defaults.color.speed),
      correlation: unit.default(defaults.color.correlation),
    }).describe(`Variasjonen i fargene: største avvik i fargetone (grader, høyst ${MAX_HUE_VARIATION}), fargestyrke (høyst ${MAX_CHROMA_VARIATION}) og lyshet (høyst ${MAX_LIGHTNESS_VARIATION}), hastighet og samspill. Små avvik holder teksten lesbar.`),
    loop: object({
      enabled: z.boolean(),
      duration: z.number().finite().min(LOOP_DURATION_LIMITS.min).max(LOOP_DURATION_LIMITS.max),
    })
      .default(defaults.loop)
      .describe(`Om forløpet gjentas sømløst, og lengden i sekunder (${LOOP_DURATION_LIMITS.min}–${LOOP_DURATION_LIMITS.max}).`),
    overrides: z
      .record(
        // Nøkkelen er nøyaktig den `overrideKey` lager, uten innledende nuller:
        // en regel under «01:00» ville ellers blitt godtatt, men aldri brukt.
        z.string().regex(/^(0|[1-9]\d*):(0|[1-9]\d*)$/, 'Et knutepunkt skrives «rad:kolonne» med hele tall uten innledende nuller, for eksempel «1:0»'),
        object({
          locked: z.boolean().optional(),
          hue: z.number().finite().min(0).max(MAX_HUE_VARIATION).optional(),
          chroma: z.number().finite().min(0).max(MAX_CHROMA_VARIATION).optional(),
          lightness: z.number().finite().min(0).max(MAX_LIGHTNESS_VARIATION).optional(),
        }),
      )
      .default({})
      .describe('Egne regler for enkeltpunkter, etter «rad:kolonne»: `locked` holder fargen fast, ellers eget største avvik i `hue`, `chroma` og `lightness`.'),
  })

  return { meshSchema, animationSchema }
}

/** Lesingen av definisjoner (import, lagrede fyll): ukjente felt ses bort fra, som før. */
export const { meshSchema, animationSchema } = definitionSchemas(z.object)

/**
 * De samme skjemaene, men et ukjent felt på hvilket som helst nivå avvises: for
 * agentene, der en skrivefeil (`motion.sped`) ellers ville gitt standardverdien
 * uten at noen fikk vite det. Bare innstillingen for ukjente felt skiller dem.
 */
export const { meshSchema: strictMeshSchema, animationSchema: strictAnimationSchema } = definitionSchemas(
  z.strictObject as typeof z.object,
)

const documentSchema = z.object({
  format: z.literal(FORMAT_ID),
  version: z.literal(FORMAT_VERSION),
  name: z.string().max(MAX_NAME_LENGTH).default('Uten navn'),
  mesh: meshSchema,
  animation: animationSchema.nullable().default(null),
})

export type ParseResult = { ok: true; document: MeshGradientDocument } | { ok: false; error: string }

/** Leser og kontrollerer en definisjon (som tekst eller allerede tolket JSON). */
export function parseDocument(input: unknown): ParseResult {
  let raw = input
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input)
    } catch {
      return { ok: false, error: 'Teksten er ikke gyldig JSON.' }
    }
  }
  const parsed = documentSchema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return { ok: false, error: `Ugyldig gradientdefinisjon (${issue.path.join('.') || 'rot'}): ${issue.message}` }
  }
  const data = parsed.data
  const { mesh } = data
  if (data.animation && (mesh.rows > GRID_LIMITS.animated.max || mesh.cols > GRID_LIMITS.animated.max)) {
    return { ok: false, error: `En animert gradient kan ha høyst ${GRID_LIMITS.animated.max} × ${GRID_LIMITS.animated.max} punkter.` }
  }
  const document: MeshGradientDocument = {
    format: FORMAT_ID,
    version: FORMAT_VERSION,
    name: data.name,
    animation: data.animation,
    mesh: {
      rows: mesh.rows,
      cols: mesh.cols,
      interpolation: mesh.interpolation,
      nodes: mesh.nodes.map((node, i) => ({
        position: constrainPosition(mesh, Math.floor(i / mesh.cols), i % mesh.cols, node.position),
        color: { ...node.color, h: normalizeHue(node.color.h) },
        handles: node.handles,
      })),
    },
  }
  if (!isMeshValid(document.mesh)) {
    return { ok: false, error: 'Geometrien i definisjonen har vrengte eller kryssende flater.' }
  }
  return { ok: true, document }
}

/** Definisjonen som lesbar JSON-tekst. Tall avrundes til seks desimaler. */
export function serializeDocument(doc: MeshGradientDocument): string {
  return JSON.stringify(doc, (_key, value: unknown) => (typeof value === 'number' && !Number.isInteger(value) ? Number(value.toFixed(6)) : value), 2)
}
