/**
 * Et fyll slik en agent skriver det (§ 14.1, § 14.2): en hex-farge som før,
 * en lineær eller radiær gradient, eller en mesh-gradient. Det samme skjemaet
 * for hvert fargefelt i REST og MCP, så en agent lærer formen én gang.
 *
 * Skjemaet beskriver formen; reglene – posisjoner, rekkefølge, midtpunkter,
 * grenser, mesh-geometrien – er domenets (`normalizeFill`), som editoren
 * bruker. En gradient som slipper gjennom her, kan derfor fortsatt avvises med
 * en forklaring, og lagres alltid i sin ene normaliserte form.
 */

import { z } from 'zod'
import {
  DEFAULT_GRADIENT_ANGLE,
  MAX_GRADIENT_ASPECT_RATIO,
  MAX_GRADIENT_STOPS,
  MIN_GRADIENT_ASPECT_RATIO,
  MIN_GRADIENT_STOPS,
} from '../domain/gradient'
import { normalizeFill, type Fill } from '../domain/fill'
import { GRID_LIMITS } from '../domain/mesh/model'
import { strictAnimationSchema, strictMeshSchema } from '../domain/mesh/serialize'

const HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

// Strengen sjekkes av domenet (`normalizeFill`), som før: det godtar også
// mellomrom rundt og store bokstaver, og et kall som virket, virker fortsatt.
const hexColorSchema = z.string().describe('En hex-farge, #rrggbb eller #rgb, som «#33475b».')

const percent = z.number().min(0).max(100)

const aspectRatioSchema = z
  .number()
  .min(MIN_GRADIENT_ASPECT_RATIO)
  .max(MAX_GRADIENT_ASPECT_RATIO)
  .nullable()
  .optional()
  .describe(
    'Gradientflatens bredde/høyde. `null` eller utelatt: objektets egne proporsjoner, som er det vanlige. Et tall (1 er kvadratisk) gir en flate med de proporsjonene, skalert til å dekke objektet.',
  )

const gradientStopSchema = z
  .strictObject({
    color: z.string().regex(HEX_COLOR).describe('Fargen, som hex.'),
    start: percent.optional().describe('Der fargen begynner, i prosent av aksen.'),
    end: percent.optional().describe('Der fargen slutter. Lik `start` (eller utelatt) gir et punkt.'),
    position: percent.optional().describe('Kortform for et punkt: `start` og `end` på samme sted.'),
  })
  .describe(
    'En farge i gradienten. Uten posisjon fordeles den jevnt mellom naboene, og den første og siste står ved 0 og 100.',
  )

const gradientShape = z
  .strictObject({
    type: z.enum(['linear', 'radial']).describe('`linear` langs en vinkel, `radial` ut fra et sentrum.'),
    stops: z
      .array(gradientStopSchema)
      .min(MIN_GRADIENT_STOPS)
      .max(MAX_GRADIENT_STOPS)
      .describe(`Fargene i rekkefølge, ${MIN_GRADIENT_STOPS}–${MAX_GRADIENT_STOPS}. Intervallene kan ikke overlappe.`),
    midpoints: z
      .array(z.number().gt(0).lt(100))
      .optional()
      .describe(
        'Ett midtpunkt per fargepar: hvor i overgangen blandingen er halvveis, i prosent av overgangen. Utelatt: 50.',
      ),
    angle: z
      .number()
      .optional()
      .describe(`Bare for \`linear\`: retningen i grader, som i CSS (0 er oppover, 90 mot høyre). Utelatt: ${DEFAULT_GRADIENT_ANGLE}.`),
    center: z
      .strictObject({ x: percent.optional(), y: percent.optional() })
      .optional()
      .describe('Bare for `radial`: sentrum i prosent av flaten. Utelatt: midt i.'),
    aspectRatio: aspectRatioSchema,
  })
  .describe(
    'En fargegradient. Tekstfargen over den utledes av kontrast over hele flaten; en gradient der verken svart eller hvit tekst er lett å lese, er lov, men gir et varsel i editoren.',
  )

const meshShape = z
  .strictObject({
    type: z.literal('mesh'),
    // Strenge på hvert nivå: en skrivefeil som `motion.sped` avvises, i stedet for å gi standardverdien.
    mesh: strictMeshSchema,
    animation: strictAnimationSchema
      .nullable()
      .optional()
      .describe(
        `\`null\` eller utelatt: en statisk gradient, som er det vanlige. Et objekt gjør den animert (høyst ${GRID_LIMITS.animated.max} × ${GRID_LIMITS.animated.max} knutepunkter); \`seed\`, \`motion\` og \`color\` må være med (de to siste kan være \`{}\`), og alt som utelates, får rolige standardverdier.`,
      ),
    aspectRatio: aspectRatioSchema,
  })
  .describe(
    'En mesh-gradient: et rutenett av fargede knutepunkter med myke overganger mellom dem, statisk eller animert. Flatene mellom punktene kan ikke vrenges eller krysse hverandre. Tekstfargen velges mot hele flaten (og hele forløpet, om den er animert).',
  )

/**
 * Domenets egen kontroll oppå formen, så en ugyldig gradient får domenets
 * forklaring allerede her – også i felt som ikke går gjennom en kommando
 * (tekstformatet, biblioteket).
 */
function domainChecked<T extends z.ZodType>(schema: T): T {
  return schema.superRefine((value, context) => {
    const normalized = normalizeFill(value, 'Ugyldig farge.')
    if (!normalized.ok) context.addIssue({ code: 'custom', message: normalized.error.message })
  }) as unknown as T
}

/**
 * Alle gradientformene: lineær, radiær og mesh. Skilt på `type`, så en feil
 * i en mesh-gradient forklares som det, og ikke bare som «ingen form passer».
 */
const anyGradientShape = z.discriminatedUnion('type', [gradientShape, meshShape])

/** Det en agent skriver for en gradient av noen type. */
export type AgentGradientInput = z.input<typeof anyGradientShape>

/** En gradient alene, for biblioteket. Kalleren normaliserer (`normalizeLibraryFill`). */
export const agentGradientSchema = domainChecked(anyGradientShape)

/**
 * Et fyll: hex-farge eller gradient. Beskrivelsen er feltets egen.
 *
 * Typen sier `Fill`, fordi det er det kommandoene tar: de normaliserer selv
 * (`normalizeFill`), så en løs gradient – uten posisjoner, med standardvinkel –
 * blir den ene lagrede formen der.
 *
 * `nullable` er her og ikke hos kalleren fordi beskrivelsen må stå ytterst: et
 * `.nullable()` utenpå en beskrevet union publiseres som `anyOf` med
 * beskrivelsen gjemt inne i den ene grenen, langt nede i et stort skjema, der en
 * MCP-klient ikke leter.
 */
export function agentFillSchema(description: string): z.ZodType<Fill, string | AgentGradientInput>
export function agentFillSchema(
  description: string,
  options: { nullable: true },
): z.ZodType<Fill | null, string | AgentGradientInput | null>
export function agentFillSchema(description: string, options?: { nullable: true }): z.ZodType {
  const fill = domainChecked(z.union([hexColorSchema, anyGradientShape]))
  return (options?.nullable ? fill.nullable() : fill).describe(description)
}
