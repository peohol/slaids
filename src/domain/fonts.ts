/**
 * The controlled font catalogue shared by the editor, Agent API and renderer.
 *
 * To halvdeler. De *kuraterte* fontene er den korte listen Slaids alltid har
 * tilbudt, med id-er, stabler og håndsatte glyfbredder uendret, så hvert dekk og
 * hvert agentkall skrevet mot dem betyr nøyaktig det samme som før. *Google
 * Fonts*-halvdelen er resten av Googles katalog (§ 15.6 B), generert inn i
 * `fontCatalogue.json`; en ny familie får id-en `fontSlug(family)` og stabelen
 * `'Family', 'Noto Sans Symbols', <generisk reserve>`.
 *
 * Nettfonter kan tegnes overalt, fordi Slaids laster filene selv; lokale fonter
 * tilbys bare i editoren og kan avhenge av maskinen som tegner dem. En nettfont
 * er *garantert* for en agent bare når katalogen også har en målt glyfbredde for
 * den – se `isGuaranteedFont`.
 */

import { FONT_WEIGHTS, GOOGLE_FAMILIES, fontSlug, loadedWeights } from './fontCatalogue'

export { FONT_WEIGHTS } from './fontCatalogue'

export interface FontOption {
  id: string
  label: string
  stack: string
  webFont?: string
  /**
   * Gjennomsnittlig glyfbredde, brukt bare av den hodeløse fit-estimatoren,
   * eller utelatt når Slaids ikke har et pålitelig estimat (en familie som
   * mangler æ, ø, å eller andre vanlige bokstaver). Se
   * `scripts/update-font-catalogue.mjs`.
   */
  advance?: number
  /** `sans-serif`, `serif`, `display`, `handwriting`, `monospace` … (Googles egne). */
  category: string
  /** Tegnsettene fonten dekker: `latin`, `latin-ext`, `cyrillic` … */
  subsets: readonly string[]
  /** De opprette vektene familien faktisk har. */
  weights: readonly number[]
  /** Plass på Googles popularitetsliste, 1 mest brukt; mangler for lokale fonter. */
  popularity?: number
  /** I den korte listen Slaids anbefaler, vist først i velgeren. */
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

/** Vestlige lokale fonter: tegnsettene velgeren fører dem under. */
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

/** Id-ene i den kuraterte halvdelen, som kode og tester kan nevne direkte. */
export type CuratedFontId = (typeof CATALOGUE)[number]['id']
/** Enhver font-id: en kuratert, eller `fontSlug` av en Google-familie. */
export type FontId = string
export type CatalogueFont = FontOption

/**
 * Den generiske reserven etter symbolfonten i en generert stabel.
 *
 * Tegnes bare mens familien lastes eller når den feilet, og velgeren sier fra
 * om det i stedet for å vise den som valget (§ 15.6 B).
 */
const CATEGORY_FALLBACK: Readonly<Record<string, string>> = {
  'sans-serif': "'Segoe UI', system-ui, sans-serif",
  serif: 'Georgia, serif',
  monospace: "Consolas, 'Courier New', monospace",
  handwriting: 'cursive',
}

/** Stabelen Slaids lagrer for en Google-familie som ikke står på den kuraterte listen. */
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

/** Alle fontene Slaids tilbyr: den kuraterte listen først, så Googles, alfabetisk. */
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

/** En nettfont etter familienavnet i Google Fonts, stavet nøyaktig som Google gjør. */
export function findFontByFamily(family: string): FontOption | undefined {
  return byWebFont.get(family)
}

export function isWebFont(font: FontOption): boolean {
  return font.webFont !== undefined
}

/**
 * Om en agent kan velge fonten: Slaids kan gi filene til enhver rendrer, *og*
 * den hodeløse estimatoren har en målt bredde for den. En nettfont uten målt
 * bredde tegnes likevel riktig overalt – editoren måler det faktiske DOM-et –
 * men en agents fit-svar for den ville vært en gjetning.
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

/** Den første familien en CSS-stabel nevner, uten anførselstegn: det stabelen tegnes i. */
export function leadingFontFamily(stack: string): string {
  const first = stack.split(',')[0]?.trim() ?? ''
  return first.replace(/^(['"])(.*)\1$/, '$2')
}

/**
 * Katalogfonten en lagret stabel betyr.
 *
 * Eksakte stabler først – de kuraterte, deres eldre skrivemåter og de genererte
 * Google-stablene. Deretter den første familien, så en Google-stabel skrevet med
 * andre reservefonter (fra en eldre katalog som førte familien under en annen
 * kategori, eller en stabel utenfra) fortsatt er den familien.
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

/** Hva en stabel heter: katalogens navn, eller stabelens egen første familie. */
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

/** Fontene i disse stablene som ingen rendrer kan få. */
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
 * Vektene som lastes for en familie: de nærmeste den faktisk har til hver av
 * `FONT_WEIGHTS` (se `loadedWeights`). En familie katalogen ikke kjenner, bes
 * om alle tre, som før.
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

/** Én flate og vekt som CSS-fontangivelse, slik `document.fonts.load/check` tar den. */
export interface WebFontSpec {
  family: string
  spec: string
}

/**
 * Hver vekt av hver flate som fullfører disse familiene, med den delte
 * symbolfonten én gang. Én regel for hva «lastet» betyr, i nettleseren
 * (`ui/fonts.ts`), i PDF-en derfra og i den hodeløse tegningen
 * (`render/chromium.ts`).
 */
export function webFontSpecs(families: readonly string[]): WebFontSpec[] {
  const specs = new Map<string, WebFontSpec>()
  for (const face of families.flatMap(webFontFaces)) {
    for (const weight of face.weights) {
      const spec = `${weight} 16px "${face.family}"`
      specs.set(spec, { family: face.family, spec })
    }
  }
  return [...specs.values()]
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
 * Et stilark med bare glyfene `text` trenger, i familiens vanlige vekt: det
 * velgeren bruker til å vise hver families eget eksempel, noen få kilobyte i
 * stedet for hele fonten.
 */
export function googleFontSampleHref(family: string, text: string): string {
  const [regular] = loadedWeights(findFontByFamily(family)?.weights ?? [400])
  return `https://fonts.googleapis.com/css2?${googleFamilyQuery(family, [regular])}&text=${encodeURIComponent(text)}`
}
