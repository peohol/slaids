/**
 * Fontene en agent kan velge, og hvordan den finner dem (§ 15.6 B).
 *
 * Katalogen har nesten to tusen familier, så kontrakten kan ikke lenger være
 * en enum i `set_theme`: tusenvis av verdier i hvert verktøyskjema er dyrt for
 * hver samtale og umulig å lese. I stedet:
 *
 *  - `list_fonts` søker i katalogen med samme regel som editorens skriftvelger
 *    (`domain/fontSearch.ts`): fritekst, kategori, skriftsystem, sortering og
 *    sider. Den er lesende og trenger ingen presentasjon.
 *  - fontfeltene i `set_theme` tar en font-id som streng, og avviser en id som
 *    ikke er garantert, med de nærmeste treffene i feilmeldingen.
 *
 * «Garantert» er det samme som før (`isGuaranteedFont`): Slaids kan gi fontens
 * filer til enhver rendrer, *og* den hodeløse fit-estimatoren har en målt
 * glyfbredde for den. Lokale fonter og familier som mangler æ, ø eller å, kan
 * finnes i et dekk en person har laget, men ikke velges av en agent.
 */

import { z } from 'zod'
import {
  CURATED_FONT_OPTIONS,
  findFontById,
  isGuaranteedFont,
  type FontOption,
} from '../../domain/fonts'
import { FONT_CATALOGUE_UPDATED } from '../../domain/fontCatalogue'
import { FONT_CATEGORIES, FONT_SORTS, searchFonts } from '../../domain/fontSearch'
import { defineOperation } from '../operation'
import { agentOk, type AgentResult } from '../types'

/** Fonter en agent kan velge, i Slaids' eget korte utvalg: anbefalingene i beskrivelsene. */
const RECOMMENDED = CURATED_FONT_OPTIONS.filter(isGuaranteedFont).map((font) => font.id)

export function isAgentFontId(id: string): boolean {
  const font = findFontById(id)
  return font !== undefined && isGuaranteedFont(font)
}

/** De nærmeste garanterte fontene til en id som ikke finnes: et forslag, ikke en gjetning. */
export function closestAgentFonts(id: string, limit = 5): string[] {
  const text = id.replace(/[-_]+/g, ' ')
  const words = text.split(' ').filter(Boolean)
  const matches = searchFonts({ text, guaranteedOnly: true })
  const loose = matches.length > 0 ? matches : searchFonts({ text: words[0] ?? '', guaranteedOnly: true })
  return loose.slice(0, limit).map((font) => font.id)
}

/** Felles beskrivelse av en font-id i alle skjemaer som tar en. */
export const FONT_ID_HINT = `En font-id fra list_fonts (garanterte fonter). Slaids' anbefalte: ${RECOMMENDED.join(', ')}. Hele Google Fonts-katalogen kan brukes: søk med list_fonts.`

/**
 * En font-id i et verktøyskjema: en streng, kontrollert mot katalogen. En id
 * som ikke er garantert, avvises med forslag, så agenten kan prøve igjen uten
 * å slå opp først.
 */
export const agentFontIdSchema = z
  .string()
  .min(1)
  .superRefine((id, context) => {
    if (isAgentFontId(id)) return
    const known = findFontById(id)
    const suggestions = closestAgentFonts(id)
    const reason = known
      ? `«${id}» finnes, men er ikke garantert for agenter (${known.webFont ? 'mangler målt bredde, for eksempel fordi æ, ø eller å mangler' : 'en lokal font som ikke kan sendes til en rendrer'}).`
      : `Ukjent font-id «${id}».`
    context.addIssue({
      code: 'custom',
      message: `${reason} ${suggestions.length > 0 ? `Nærmeste garanterte: ${suggestions.join(', ')}.` : 'Søk med list_fonts.'}`,
    })
  })
  .describe(FONT_ID_HINT)

/* ------------------------------------------------------------------ *
 * list_fonts
 * ------------------------------------------------------------------ */

export interface FontListEntry {
  fontId: string
  label: string
  /** `sans-serif`, `serif`, `display`, `handwriting` eller `monospace`. */
  category: string
  /** Tegnsettene fonten dekker: `latin`, `latin-ext`, `cyrillic` … */
  subsets: readonly string[]
  /** Oppretthengende vekter familien har. 400, 600 og 700 brukes; mangler en, lages den av nettleseren. */
  weights: readonly number[]
  /** Plass på Googles popularitetsliste, 1 mest brukt. */
  popularity: number | null
  /** I Slaids' korte, anbefalte utvalg. */
  recommended: boolean
  /** Kan velges i set_theme; se beskrivelsen av operasjonen. */
  guaranteed: boolean
}

function entry(font: FontOption): FontListEntry {
  return {
    fontId: font.id,
    label: font.label,
    category: font.category,
    subsets: font.subsets,
    weights: font.weights,
    popularity: font.popularity ?? null,
    recommended: font.curated,
    guaranteed: isGuaranteedFont(font),
  }
}

const LIST_LIMIT_MAX = 100

export const listFontsOperation = defineOperation({
  name: 'list_fonts',
  summary: `Søk i fontkatalogen: hele Google Fonts (${FONT_CATALOGUE_UPDATED}) og Slaids' egne. Svaret gir font-id-ene set_theme tar. Som standard bare garanterte fonter – de Slaids kan tegne i alle visninger og i et rendret preview, og som fit-målingen har en målt bredde for, med æ, ø og å. Uten søk står Slaids' anbefalte først (recommended), deretter de mest brukte.`,
  mutates: false,
  scopes: ['presentations:read'],
  input: z.strictObject({
    query: z.string().max(100).optional().describe('Fritekst mot navnet, for eksempel «garamond» eller «slab».'),
    category: z
      .enum(FONT_CATEGORIES as [string, ...string[]])
      .optional()
      .describe('Bare én kategori.'),
    subset: z
      .string()
      .max(40)
      .optional()
      .describe('Bare fonter som dekker dette tegnsettet, for eksempel latin, latin-ext, cyrillic, greek, vietnamese.'),
    sort: z
      .enum(FONT_SORTS)
      .optional()
      .describe('popularity (standard: mest brukt først) eller alphabetical.'),
    includeUnguaranteed: z
      .boolean()
      .optional()
      .describe('Ta med fonter set_theme ikke tar: lokale fonter og familier uten målt bredde. Til å lese et dekk en person har laget.'),
    limit: z.number().int().min(1).max(LIST_LIMIT_MAX).optional().describe(`Antall treff, 1–${LIST_LIMIT_MAX} (standard 30).`),
    offset: z.number().int().min(0).optional().describe('Hopp over så mange treff, for neste side.'),
  }),
  run(_context, input): Promise<AgentResult<{ total: number; fonts: FontListEntry[] }>> {
    const matches = searchFonts({
      text: input.query,
      category: input.category,
      subset: input.subset,
      sort: input.sort,
      guaranteedOnly: !input.includeUnguaranteed,
    })
    // Uten søk og egen sortering er Slaids' anbefalte de første forslagene.
    const ordered =
      input.query || input.sort
        ? matches
        : [...matches.filter((font) => font.curated), ...matches.filter((font) => !font.curated)]
    const offset = input.offset ?? 0
    const limit = input.limit ?? 30
    return Promise.resolve(
      agentOk({ total: ordered.length, fonts: ordered.slice(offset, offset + limit).map(entry) }),
    )
  },
})

export const fontOperations = [listFontsOperation]
