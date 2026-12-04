/**
 * The controlled font catalogue shared by the editor, Agent API and renderer.
 *
 * Two halves. The *curated* fonts are the short list Slaids has always offered,
 * with their ids, stacks and hand-set glyph advances unchanged, so every deck
 * and every agent call written against them means exactly what it did. The
 * *Google Fonts* half is the rest of Google's catalogue (§ 15.6 B), generated
 * into `fontCatalogue.json`; a new family gets the id `fontSlug(family)` and the
 * stack `'Family', 'Noto Sans Symbols', <generic fallback>`.
 *
 * Web fonts can be drawn anywhere because Slaids loads their bytes itself;
 * local fonts are offered only in the editor and may depend on the machine
 * drawing them. A web font is *guaranteed* to an agent only when the catalogue
 * also has a measured glyph advance for it — see `isGuaranteedFont`.
 */

import { FONT_WEIGHTS, GOOGLE_FAMILIES, fontSlug, loadedWeights } from './fontCatalogue'

export { FONT_WEIGHTS } from './fontCatalogue'

export interface FontOption {
  id: string
  label: string
  stack: string
  webFont?: string
  /**
   * Average glyph advance used only by the headless fit estimator, or absent
   * when Slaids has no reliable estimate (a family that lacks æ, ø, å or other
   * common letters). See `scripts/update-font-catalogue.mjs`.
   */
  advance?: number
  /** `sans-serif`, `serif`, `display`, `handwriting`, `monospace` … (Google's own). */
  category: string
  /** Character sets the font covers: `latin`, `latin-ext`, `cyrillic` … */
  subsets: readonly string[]
  /** Upright weights the family really has. */
  weights: readonly number[]
  /** Rank on Google's popularity list, 1 most used; absent for local fonts. */
  popularity?: number
  /** One of the short list Slaids recommends, shown first in the chooser. */
  curated: boolean
}

export const DEFAULT_ADVANCE_RATIO = 0.5

/**
 * Guaranteed fallback for characters commonly used in presentation text but
 * absent from display fonts. `Noto Sans Symbols` deliberately covers Unicode's
 * basic Arrows block (including U+2194 LEFT RIGHT ARROW). `Noto Sans Symbols 2`
 * covers many supplemental symbols but does not cover that block reliably in
 * the Google Fonts web build, which is why it must not be the only fallback.
 */
export const SYMBOL_FALLBACK_WEB_FONT = 'Noto Sans Symbols'
export const SYMBOL_FALLBACK_WEIGHTS: readonly number[] = [400]

/** Western local fonts: what the chooser files them under. */
const LOCAL_SUBSETS: readonly string[] = ['latin', 'latin-ext']

interface CuratedEntry {
  id: string
  label: string
  stack: string
  webFont?: string
  advance: number
  category: string
}

const CATALOGUE = [
  {
    id: 'quicksand',
    label: 'Quicksand',
    stack: "'Quicksand', 'Noto Sans Symbols', 'Segoe UI', system-ui, sans-serif",
    webFont: 'Quicksand',
    advance: 0.52,
    category: 'sans-serif',
  },
  {
    id: 'atkinson',
    label: 'Atkinson Hyperlegible Next',
    stack: "'Atkinson Hyperlegible Next', 'Noto Sans Symbols', 'Segoe UI', system-ui, sans-serif",
    webFont: 'Atkinson Hyperlegible Next',
    advance: 0.52,
    category: 'sans-serif',
  },
  {
    id: 'open-sans',
    label: 'Open Sans',
    stack: "'Open Sans', 'Noto Sans Symbols', 'Segoe UI', system-ui, sans-serif",
    webFont: 'Open Sans',
    advance: 0.51,
    category: 'sans-serif',
  },
  {
    id: 'system',
    label: 'System',
    stack: "system-ui, 'Segoe UI', Roboto, Arial, sans-serif",
    advance: 0.5,
    category: 'sans-serif',
  },
  {
    id: 'segoe',
    label: 'Segoe UI',
    stack: "'Segoe UI', system-ui, sans-serif",
    advance: 0.5,
    category: 'sans-serif',
  },
  {
    id: 'inter',
    label: 'Inter',
    stack: "'Inter', 'Noto Sans Symbols', 'Segoe UI', system-ui, sans-serif",
    webFont: 'Inter',
    advance: 0.52,
    category: 'sans-serif',
  },
  {
    id: 'plus-jakarta-sans',
    label: 'Plus Jakarta Sans',
    stack: "'Plus Jakarta Sans', 'Noto Sans Symbols', 'Segoe UI', system-ui, sans-serif",
    webFont: 'Plus Jakarta Sans',
    advance: 0.51,
    category: 'sans-serif',
  },
  { id: 'arial', label: 'Arial', stack: 'Arial, Helvetica, sans-serif', advance: 0.5, category: 'sans-serif' },
  {
    id: 'calibri',
    label: 'Calibri',
    stack: 'Calibri, Candara, Segoe, sans-serif',
    advance: 0.46,
    category: 'sans-serif',
  },
  { id: 'verdana', label: 'Verdana', stack: 'Verdana, Geneva, sans-serif', advance: 0.58, category: 'sans-serif' },
  { id: 'tahoma', label: 'Tahoma', stack: 'Tahoma, Verdana, sans-serif', advance: 0.52, category: 'sans-serif' },
  { id: 'georgia', label: 'Georgia', stack: "Georgia, 'Times New Roman', serif", advance: 0.51, category: 'serif' },
  {
    id: 'times',
    label: 'Times New Roman',
    stack: "'Times New Roman', Times, serif",
    advance: 0.45,
    category: 'serif',
  },
  { id: 'cambria', label: 'Cambria', stack: 'Cambria, Georgia, serif', advance: 0.49, category: 'serif' },
  {
    id: 'consolas',
    label: 'Consolas',
    stack: "Consolas, 'Courier New', monospace",
    advance: 0.55,
    category: 'monospace',
  },
  {
    id: 'source-sans',
    label: 'Source Sans 3',
    stack: "'Source Sans 3', 'Noto Sans Symbols', 'Segoe UI', sans-serif",
    webFont: 'Source Sans 3',
    advance: 0.48,
    category: 'sans-serif',
  },
  {
    id: 'merriweather',
    label: 'Merriweather',
    stack: "'Merriweather', 'Noto Sans Symbols', Georgia, serif",
    webFont: 'Merriweather',
    advance: 0.56,
    category: 'serif',
  },
  {
    id: 'space-grotesk',
    label: 'Space Grotesk',
    stack: "'Space Grotesk', 'Noto Sans Symbols', 'Segoe UI', sans-serif",
    webFont: 'Space Grotesk',
    advance: 0.53,
    category: 'sans-serif',
  },
] as const satisfies readonly CuratedEntry[]

/** The ids of the curated half, which code and tests may name directly. */
export type CuratedFontId = (typeof CATALOGUE)[number]['id']
/** Any font id: a curated one, or `fontSlug` of a Google family. */
export type FontId = string
export type CatalogueFont = FontOption

/**
 * The generic fallback after the symbol font in a generated stack.
 *
 * Only ever drawn while the family is loading or when it failed, and the
 * chooser says so rather than presenting it as the choice (§ 15.6 B).
 */
const CATEGORY_FALLBACK: Readonly<Record<string, string>> = {
  'sans-serif': "'Segoe UI', system-ui, sans-serif",
  serif: 'Georgia, serif',
  monospace: "Consolas, 'Courier New', monospace",
  handwriting: 'cursive',
}

/** The stack Slaids stores for a Google family that is not on the curated list. */
export function googleFontStack(family: string, category: string): string {
  const fallback = CATEGORY_FALLBACK[category] ?? 'system-ui, sans-serif'
  return `'${family}', '${SYMBOL_FALLBACK_WEB_FONT}', ${fallback}`
}

function buildCatalogue(): FontOption[] {
  const google = new Map(GOOGLE_FAMILIES.map((entry) => [entry.family, entry]))
  const curated: FontOption[] = CATALOGUE.map((entry) => {
    const source = 'webFont' in entry ? google.get(entry.webFont) : undefined
    return {
      ...entry,
      subsets: source?.subsets ?? LOCAL_SUBSETS,
      weights: source?.weights ?? FONT_WEIGHTS,
      ...(source ? { popularity: source.popularity } : {}),
      curated: true,
    }
  })
  const taken = new Set(curated.map((font) => font.id))
  const curatedFamilies = new Set(curated.flatMap((font) => (font.webFont ? [font.webFont] : [])))
  const rest: FontOption[] = GOOGLE_FAMILIES.filter((entry) => !curatedFamilies.has(entry.family)).map(
    (entry) => {
      const slug = fontSlug(entry.family)
      const id = taken.has(slug) ? `google-${slug}` : slug
      taken.add(id)
      return {
        id,
        label: entry.family,
        stack: googleFontStack(entry.family, entry.category),
        webFont: entry.family,
        ...(entry.advance === undefined ? {} : { advance: entry.advance }),
        category: entry.category,
        subsets: entry.subsets,
        weights: entry.weights,
        popularity: entry.popularity,
        curated: false,
      }
    },
  )
  return [...curated, ...rest]
}

/** Every font Slaids offers: the curated list first, then Google's, alphabetically. */
export const FONT_OPTIONS: readonly FontOption[] = buildCatalogue()
export const CURATED_FONT_OPTIONS: readonly FontOption[] = FONT_OPTIONS.filter((font) => font.curated)

/**
 * Font stacks are persisted presentation data. These aliases keep decks written
 * both before symbol fallback existed and during the brief Symbols-2 fallback
 * version recognizable as the same catalogue font. Rendering canonicalizes them
 * without rewriting the stored document.
 */
const LEGACY_WEB_STACKS: Partial<Record<CuratedFontId, readonly string[]>> = {
  quicksand: [
    "'Quicksand', 'Segoe UI', system-ui, sans-serif",
    "'Quicksand', 'Noto Sans Symbols 2', 'Segoe UI', system-ui, sans-serif",
  ],
  atkinson: [
    "'Atkinson Hyperlegible Next', 'Segoe UI', system-ui, sans-serif",
    "'Atkinson Hyperlegible Next', 'Noto Sans Symbols 2', 'Segoe UI', system-ui, sans-serif",
  ],
  'open-sans': [
    "'Open Sans', 'Segoe UI', system-ui, sans-serif",
    "'Open Sans', 'Noto Sans Symbols 2', 'Segoe UI', system-ui, sans-serif",
  ],
  inter: [
    "'Inter', 'Segoe UI', system-ui, sans-serif",
    "'Inter', 'Noto Sans Symbols 2', 'Segoe UI', system-ui, sans-serif",
  ],
  'source-sans': [
    "'Source Sans 3', 'Segoe UI', sans-serif",
    "'Source Sans 3', 'Noto Sans Symbols 2', 'Segoe UI', sans-serif",
  ],
  merriweather: [
    "'Merriweather', Georgia, serif",
    "'Merriweather', 'Noto Sans Symbols 2', Georgia, serif",
  ],
  'space-grotesk': [
    "'Space Grotesk', 'Segoe UI', sans-serif",
    "'Space Grotesk', 'Noto Sans Symbols 2', 'Segoe UI', sans-serif",
  ],
}

const byId = new Map(FONT_OPTIONS.map((font) => [font.id, font]))
const byWebFont = new Map(
  FONT_OPTIONS.flatMap((font) => (font.webFont ? [[font.webFont, font] as const] : [])),
)
const byStack = new Map<string, FontOption>()
for (const font of FONT_OPTIONS) {
  byStack.set(font.stack, font)
  for (const legacy of LEGACY_WEB_STACKS[font.id as CuratedFontId] ?? []) byStack.set(legacy, font)
}

export function findFontById(id: string): FontOption | undefined {
  return byId.get(id)
}

/** A web font by its Google Fonts family name, exactly as Google spells it. */
export function findFontByFamily(family: string): FontOption | undefined {
  return byWebFont.get(family)
}

export function isWebFont(font: FontOption): boolean {
  return font.webFont !== undefined
}

/**
 * Whether an agent may choose this font: Slaids can hand its bytes to any
 * renderer *and* the headless estimator has a measured advance for it. A web
 * font without one is still drawn correctly everywhere — the editor measures
 * the real DOM — but an agent's fit answer for it would be a guess.
 */
export function isGuaranteedFont(font: FontOption): boolean {
  return font.webFont !== undefined && font.advance !== undefined
}

export const GUARANTEED_FONT_IDS: readonly FontId[] = FONT_OPTIONS.filter(isGuaranteedFont).map(
  (font) => font.id,
)

export function fontStackFor(id: FontId): string {
  const font = findFontById(id)
  if (!font) throw new Error(`unknown font: ${id}`)
  return font.stack
}

export const DEFAULT_HEADING_FONT = fontStackFor('quicksand' satisfies CuratedFontId)
export const DEFAULT_BODY_FONT = fontStackFor('atkinson' satisfies CuratedFontId)

/* ------------------------------------------------------------------ *
 * Temaets skrifter (§ 15.6 B)
 * ------------------------------------------------------------------ */

/**
 * Rollene en skrift kan ha i temaet:
 *
 *  - `titles`: slidetitler, pillene på forsiden og inndelingene, sidetitler på
 *    QR- og miniappsider og overskrifter i teksten;
 *  - `cardTitles`: titlene i kort med tittel og kort med tittel og bilde;
 *  - `body`: brødtekst.
 */
export const THEME_FONT_ROLES = ['titles', 'cardTitles', 'body'] as const
export type ThemeFontRole = (typeof THEME_FONT_ROLES)[number]

/**
 * Skriftene temaet lagrer: én felles familie (`base`) og eventuelt en egen
 * familie per rolle. En rolle som mangler, følger `base` – også når `base`
 * endres senere. Hver verdi er en CSS-fontstabel, slik dokumenter alltid har
 * lagret skrifter, så gamle stabler og font-id-er (`findFontByStack`) virker
 * uendret. Ingen skrift per slide.
 */
export interface ThemeFonts {
  base: string
  titles?: string
  cardTitles?: string
  body?: string
}

/** Standardtemaets skrifter: Quicksand overalt, unntatt brødteksten i Atkinson. */
export function defaultThemeFonts(): ThemeFonts {
  return { base: DEFAULT_HEADING_FONT, body: DEFAULT_BODY_FONT }
}

/** Skriften en rolle tegnes i: rollens egen, ellers den felles. */
export function themeFont(theme: { fonts: ThemeFonts }, role: ThemeFontRole): string {
  return theme.fonts[role] ?? theme.fonts.base
}

/**
 * Skriftene etter et valg i en velger for én rolle, uten at andre roller endres
 * mer enn velgeren lover.
 *
 * Har rollen en egen skrift, settes den, og ingenting annet endres. Følger den
 * den felles skriften, settes den felles: da følger også rollene i `follows`
 * med, mens alle andre roller som fulgte, holdes fast på skriften de viste.
 * Temaeditorens «Font for titler» tar korttitlene med på den måten, slik
 * overskriftsskriften alltid har gjort, og holder brødteksten fast.
 */
export function withChosenFont(
  fonts: ThemeFonts,
  role: ThemeFontRole,
  stack: string,
  follows: readonly ThemeFontRole[] = [],
): ThemeFonts {
  if (fonts[role] !== undefined) return { ...fonts, [role]: stack }
  const next: ThemeFonts = { ...fonts, base: stack }
  for (const other of THEME_FONT_ROLES) {
    if (other !== role && !follows.includes(other) && fonts[other] === undefined) next[other] = fonts.base
  }
  return next
}

/** Skriften hver rolle tegnes i. */
export function themeFontsByRole(theme: { fonts: ThemeFonts }): Record<ThemeFontRole, string> {
  return { titles: themeFont(theme, 'titles'), cardTitles: themeFont(theme, 'cardTitles'), body: themeFont(theme, 'body') }
}

/** De ulike stablene temaet faktisk tegner i, i fast rekkefølge – det som må lastes. */
export function themeFontStacks(theme: { fonts: ThemeFonts }): string[] {
  return [...new Set(THEME_FONT_ROLES.map((role) => themeFont(theme, role)))]
}

function isFontStack(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/** Hvorfor lagrede skrifter ikke er gyldige, eller `null`. */
export function themeFontsRefusal(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return 'Skriftene må være et objekt med base og eventuelt titles, cardTitles og body.'
  }
  const record = value as Record<string, unknown>
  if (!isFontStack(record.base)) return 'base må være en skrift.'
  for (const key of Object.keys(record)) {
    if (key === 'base') continue
    if (!THEME_FONT_ROLES.includes(key as ThemeFontRole)) return `Ukjent skriftrolle «${key}».`
    if (!isFontStack(record[key])) return `${key} må være en skrift; utelat den for å følge base.`
  }
  return null
}

/** Bare de kjente rollene, i fast rekkefølge. */
export function pickThemeFonts(fonts: ThemeFonts): ThemeFonts {
  const picked: ThemeFonts = { base: fonts.base }
  for (const role of THEME_FONT_ROLES) {
    if (fonts[role] !== undefined) picked[role] = fonts[role]
  }
  return picked
}

/**
 * Lagrede skrifter, reparert. Et tema fra før rollene (v27 og eldre, med
 * `headingFontFamily` og `bodyFontFamily`) gjøres om slik at alt tegnes som
 * før: overskriftsskriften blir den felles, og brødteksten får sin egen når
 * den var en annen. Manglende eller tomme verdier blir standardtemaets. Delt
 * av migreringen, reparasjonen av lagrede dekk og lesingen av temamaler.
 */
export function themeFontsOrDefault(theme: Record<string, unknown>): ThemeFonts {
  const stored = theme.fonts
  if (typeof stored === 'object' && stored !== null && !Array.isArray(stored)) {
    const record = stored as Record<string, unknown>
    const fonts: ThemeFonts = { base: isFontStack(record.base) ? record.base.trim() : DEFAULT_HEADING_FONT }
    for (const role of THEME_FONT_ROLES) {
      if (isFontStack(record[role])) fonts[role] = (record[role] as string).trim()
    }
    return fonts
  }
  const heading = isFontStack(theme.headingFontFamily) ? theme.headingFontFamily.trim() : DEFAULT_HEADING_FONT
  const body = isFontStack(theme.bodyFontFamily) ? theme.bodyFontFamily.trim() : DEFAULT_BODY_FONT
  return body === heading ? { base: heading } : { base: heading, body }
}

/** The first family a CSS stack names, unquoted: what the stack is drawn in. */
export function leadingFontFamily(stack: string): string {
  const first = stack.split(',')[0]?.trim() ?? ''
  return first.replace(/^(['"])(.*)\1$/, '$2')
}

/**
 * The catalogue font a persisted stack means.
 *
 * Exact stacks first — the curated ones, their legacy spellings and the
 * generated Google ones. Then the leading family, so a Google stack written
 * with other fallbacks (an older catalogue that filed the family under another
 * category, or a stack from outside) is still that family.
 */
export function findFontByStack(stack: string): FontOption | undefined {
  return byStack.get(stack) ?? byWebFont.get(leadingFontFamily(stack))
}

export function renderFontStack(stack: string): string {
  return findFontByStack(stack)?.stack ?? stack
}

/**
 * Temaets skrifter med hver lagret stabel byttet til katalogens gjeldende
 * (`renderFontStack`). Det samme objektet når ingenting endres.
 */
export function renderThemeFonts(fonts: ThemeFonts): ThemeFonts {
  const rendered: ThemeFonts = { base: renderFontStack(fonts.base) }
  for (const role of THEME_FONT_ROLES) {
    const stack = fonts[role]
    if (stack !== undefined) rendered[role] = renderFontStack(stack)
  }
  const same = rendered.base === fonts.base && THEME_FONT_ROLES.every((role) => rendered[role] === fonts[role])
  return same ? fonts : rendered
}

/** What a stack is called: the catalogue's label, or the stack's own first family. */
export function fontLabelFor(stack: string): string {
  return findFontByStack(stack)?.label ?? (leadingFontFamily(stack) || stack)
}

export function advanceRatioFor(stack: string | undefined): number {
  if (!stack) return DEFAULT_ADVANCE_RATIO
  return findFontByStack(stack)?.advance ?? DEFAULT_ADVANCE_RATIO
}

/** Authored Google Fonts families named by the supplied persisted stacks. */
export function webFontsFor(stacks: readonly string[]): string[] {
  const families = new Set<string>()
  for (const stack of stacks) {
    const font = findFontByStack(stack)
    if (font?.webFont) families.add(font.webFont)
  }
  return [...families]
}

/** The fonts in these stacks that no renderer can be handed. */
export function localFontsFor(stacks: readonly string[]): string[] {
  const names = new Set<string>()
  for (const stack of stacks) {
    const font = findFontByStack(stack)
    if (font && isWebFont(font)) continue
    names.add(font?.label ?? stack)
  }
  return [...names]
}

export interface WebFontFaceRequest {
  family: string
  weights: readonly number[]
}

/**
 * The weights loaded for a family: the nearest it really has to each of
 * `FONT_WEIGHTS` (see `loadedWeights`). A family the catalogue does not know
 * is asked for all three, as before.
 */
export function webFontWeights(family: string): readonly number[] {
  if (family === SYMBOL_FALLBACK_WEB_FONT) return SYMBOL_FALLBACK_WEIGHTS
  const font = findFontByFamily(family)
  return font ? loadedWeights(font.weights) : FONT_WEIGHTS
}

/** Every face that completes one authored web font. */
export function webFontFaces(family: string): WebFontFaceRequest[] {
  if (family === SYMBOL_FALLBACK_WEB_FONT) {
    return [{ family, weights: SYMBOL_FALLBACK_WEIGHTS }]
  }
  return [
    { family, weights: webFontWeights(family) },
    { family: SYMBOL_FALLBACK_WEB_FONT, weights: SYMBOL_FALLBACK_WEIGHTS },
  ]
}

function googleFamilyQuery(family: string, weights: readonly number[]): string {
  const encoded = encodeURIComponent(family).replace(/%20/g, '+')
  return weights.length === 1 && weights[0] === 400
    ? `family=${encoded}`
    : `family=${encoded}:wght@${weights.join(';')}`
}

/** One Google Fonts stylesheet containing the authored family and symbol fallback. */
export function googleFontsHref(family: string): string {
  const queries = webFontFaces(family).map(({ family: face, weights }) =>
    googleFamilyQuery(face, weights),
  )
  return `https://fonts.googleapis.com/css2?${queries.join('&')}&display=swap`
}

/**
 * A stylesheet with only the glyphs `text` needs, in the family's regular
 * weight: what the chooser uses to show each family's own sample, a few
 * kilobytes instead of the whole font.
 */
export function googleFontSampleHref(family: string, text: string): string {
  const [regular] = loadedWeights(findFontByFamily(family)?.weights ?? [400])
  return `https://fonts.googleapis.com/css2?${googleFamilyQuery(family, [regular])}&text=${encodeURIComponent(text)}`
}
