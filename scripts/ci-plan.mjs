#!/usr/bin/env node
/**
 * Avgjør hvor mye en CI-kjøring skal kontrollere, ut fra hva som er endret.
 *
 * Arbeidsflytene kjører alltid jobbene med de påkrevde navnene, så sjekkene på
 * `main` får et svar hver gang. Dette skriptet bestemmer hva som kjøres inne i
 * dem, og skriver i jobbsammendraget hva som ble kjørt, hvilke filer som
 * avgjorde det, og hvorfor resten ikke trengtes. Reglene, nivåene og
 * begrunnelsen står i `docs/E2E_CI.md`; her er de som kode.
 *
 * ## Risikonivå
 *
 * Grunnlaget er hele PR-ens endring: flettecommiten mot `main`, aldri bare
 * siste commit. Hver endret fil får et nivå fra regeltabellen `RULES` (første
 * regel som passer, gjelder), og PR-en får det høyeste nivået blant filene og
 * unionen av det filene krever:
 *
 * - **ingen** – dokumentasjon uten driftseffekt. Bare enhetstestene som leser
 *   de endrede dokumentene, kjøres.
 * - **lav** – bare tester, bare referansebilder, eller stilark utenom
 *   slidetegningen. De endrede testene kjøres, og typesjekk, lint, bygg og
 *   visuelle tester der endringen kan påvirke dem.
 * - **moderat** – ordinær funksjonsutvikling. Alt i «Tester»; i nettleseren
 *   den faste kjernen (`@pr`) og områdegruppene filene hører til
 *   (`@omr-…`, tabellen `AREA_RULES`).
 * - **høy** – sentral geometri, tegning, datamodell, persistens, innlogging,
 *   deling, server og API, database, avhengigheter og CI-oppsettet selv. Alt,
 *   også hele nettlesersuiten, delt på flere runnere.
 *
 * Det som er uklart, gir bredere kontroll, aldri smalere: en fil ingen regel
 * kjenner, er **høy**, og en appfil uten områdegruppe er **høy** fordi
 * rekkevidden ikke er kjent. Å teste én gang for mye koster minutter; å hoppe
 * over en test som trengtes, slipper utestet kode inn på `main`.
 *
 * ## Det som allerede er kontrollert
 *
 * - **Tester, push til `main`:** En PR-kjøring med *fullstendig* kontroll
 *   legger igjen en markør oppkalt etter Git-treet den testet
 *   (`testet-tre-<tre>`). Får `main` det samme treet, er koden allerede testet.
 *   En begrenset kjøring legger aldri igjen markøren, så den kan ikke senere
 *   se ut som full testing.
 * - **Nettlesertester, natt:** Hele suiten har allerede bestått på nøyaktig
 *   denne commiten en tidligere natt. En natt som feilet, kjøres alltid igjen.
 *
 * ## Bruk
 *
 * - `node scripts/ci-plan.mjs tester|nettlesertester` – lager planen i en
 *   GitHub Actions-jobb (`actions: read`), skriver den som JSON til
 *   `GITHUB_OUTPUT` (`plan=…`) og sammendraget til `GITHUB_STEP_SUMMARY`.
 * - `node scripts/ci-plan.mjs utfør lint|enhetstester|nettlesertester` – kjører
 *   ett steg i planen fra miljøvariabelen `CI_PLAN`. Filnavnene går som
 *   argumenter til prosessen, aldri gjennom et skall.
 * - `node scripts/ci-plan.mjs driftseffekt <fra> <til>` – om endringen mellom to
 *   commiter påvirker det Vercel bygger og serverer. Avslutter med 0 når den
 *   ikke gjør det (bygget kan hoppes over) og 1 når den gjør det, er usikker
 *   eller feiler. Brukes av `scripts/vercel-ignore-build.sh`.
 *
 * Ingen avhengigheter, med vilje: planen lages før `npm ci`, så en kjøring som
 * ikke trenger installasjon, koster sekunder.
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// ---------------------------------------------------------------------------
// Nivåer, områder og regler
// ---------------------------------------------------------------------------

/** Nivåene, fra lavest til høyest. */
export const LEVELS = ['ingen', 'lav', 'moderat', 'høy']

/** Taggen på den faste kjernen av nettlesertester. */
export const CORE_TAG = '@pr'

/** Områdegruppene i nettlesersuiten; taggen er `areaTag(område)`. */
export const AREAS = ['redigering', 'tema', 'presentasjon', 'deling', 'eksport', 'media', 'mobil', 'bibliotek']

/** Taggen til en områdegruppe. */
export function areaTag(area) {
  return `@omr-${area}`
}

/** Hvor mange runnere hele nettlesersuiten deles på. */
export const FULL_SUITE_SHARDS = 4

/**
 * En regel: hvilke filer den gjelder, nivået de gir, hvilken slags endring det
 * er (avgjør hvilke tester som er relevante), og om filene har driftseffekt
 * (påvirker det Vercel bygger og serverer).
 *
 * `areas` på en moderat regel: en fast liste, eller utelatt for å slå opp i
 * `AREA_RULES`. `visual`: endringen kan endre utseendet, så de visuelle
 * testene kjøres.
 */
function rule(level, kind, why, globs, { drift, areas, visual = false }) {
  return { level, kind, why, globs, drift, areas, visual, patterns: globs.map(globToRegExp) }
}

/** Reglene, i rekkefølge: første regel som passer en fil, gjelder. */
export const RULES = [
  // Tester og testgrunnlag. Ingen av dem havner i appen.
  rule('lav', 'enhetstest', 'endret enhetstest', ['**/*.test.{ts,tsx}'], { drift: false }),
  rule('lav', 'referansebilde', 'endret visuelt referansebilde', ['e2e/*.spec.ts-snapshots/**'], { drift: false }),
  rule('lav', 'nettlesertest', 'endret nettlesertest', ['e2e/*.spec.ts'], { drift: false }),
  rule('lav', 'nettleserstøtte', 'endret hjelpefil for nettlesertestene', ['e2e/**'], { drift: false }),

  // Dokumentasjon. Om kode importerer et dokument, gjelder ikke regelen (se `classify`).
  rule('ingen', 'dokumentasjon', 'dokumentasjon', ['**/*.md', 'docs/**', 'tsconfig.tsbuildinfo'], { drift: false }),

  // Det som bygger, tester og ruller ut appen.
  rule(
    'høy',
    'bygg',
    'bygg, avhengigheter eller utrulling',
    [
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      'vite.config.ts',
      'vite.agent-api.config.ts',
      'vite.share-page.config.ts',
      'vercel.json',
      'index.html',
      'video-player.html',
      'scripts/check-agent-bundle.mjs',
      'scripts/check-share-page-bundle.mjs',
      // Versjonsmerket i appbygget (sak #261).
      'scripts/appVersionPlugin.ts',
      'scripts/vercel-ignore-build.sh',
    ],
    { drift: true },
  ),
  rule(
    'høy',
    'ci',
    'CI-oppsettet eller testoppsettet selv',
    ['.github/**', 'scripts/ci-plan.{mjs,d.mts}', 'scripts/deploy-migrations.sh', 'playwright.config.ts', 'vitest.setup.ts'],
    { drift: false },
  ),
  rule('lav', 'lintoppsett', 'lintoppsettet', ['eslint.config.js'], { drift: false }),
  rule('høy', 'database', 'database, migrasjoner eller Supabase-funksjoner', ['supabase/**'], { drift: false }),
  rule('høy', 'server', 'server og agent-API-ets endepunkter', ['api/**', 'src/server/**'], { drift: true }),
  rule(
    'høy',
    'tegning',
    'slidetegningen (editor, presentasjon, deling og PDF tegner med den)',
    ['src/render/**', 'src/export/**', 'src/fonts/**', 'src/ui/slide/**', 'src/styles/slide.css'],
    { drift: true },
  ),
  rule(
    'høy',
    'tilgang',
    'lagring, innlogging, tilgang eller deling',
    [
      'src/persistence/**',
      'src/supabase/**',
      'src/sharing/**',
      'src/video/**',
      'src/ui/auth/**',
      'src/ui/share/**',
      'src/state/{autosave,session,sharing,folderSharing}.ts',
      'src/agent/assetStore.ts',
      'src/agent/operations/sharing.ts',
    ],
    { drift: true },
  ),
  rule(
    'høy',
    'datamodell',
    'datamodellen',
    [
      'src/domain/{types,schema,migrations,validation,revision,richdoc,content,docs,ids,constants,digest,pages,sharing}.ts',
      'src/domain/keyframes/**',
      'src/state/store.ts',
    ],
    { drift: true },
  ),
  rule(
    'høy',
    'geometri',
    'sentral geometri (soner, mål, tilpasning og soneredigering)',
    [
      'src/domain/{geometry,layout,fit,negativeSpace,softSize,ratios,contentSize,imageGeometry}.ts',
      'src/state/measure.tsx',
      'src/state/zoneScales.ts',
      'src/domain/commands/{layout,fitGuard}.ts',
      // Soneredigeringen i editoren: deling, dra og mål.
      'src/ui/editor/{ZoneOverlay,ZoneSizeControls,ZoneDropZone,SplitModal,SplitPreview,ShrunkZoneMarker,EditableZoneContent}.tsx',
      'src/ui/editor/{spanDrag,ratioDrag,softLimitDrag,subfieldDrag,zoneGesture,stageGestures,splitDraft,splitPreviewModel,placement}.ts',
      'src/ui/editor/useSubfieldDrag.tsx',
    ],
    { drift: true },
  ),
  rule('høy', 'ruting', 'rutingen til innlogging, deling og appen', ['src/Root.tsx', 'src/routing.ts'], { drift: true }),

  // Stilark utenom slidetegningen: utseendet, ikke oppførselen.
  rule('lav', 'stil', 'stilark', ['src/**/*.css'], { drift: true, visual: true }),

  // Ordinær funksjonsutvikling: områdene slås opp i `AREA_RULES`.
  rule('moderat', 'app', 'appkode', ['src/ui/**'], { drift: true, visual: true }),
  rule('moderat', 'app', 'appkode', ['src/**'], { drift: true }),
  rule('moderat', 'verktøy', 'prototype, eksempel eller hjelpeskript utenfor appen', ['prototypes/**', 'examples/**', 'scripts/**'], {
    drift: false,
    areas: [],
  }),
]

/** Det som gjelder en fil ingen regel kjenner. */
const UNKNOWN = {
  level: 'høy',
  kind: 'ukjent',
  why: 'ingen regel kjenner filen, så rekkevidden er ukjent',
  drift: true,
  visual: false,
}

/** Hvilke områdegrupper i nettlesersuiten en appfil hører til. Første regel som passer, gjelder. */
export const AREA_RULES = [
  area(['media'], ['src/agent/image.ts', 'src/agent/operations/{assets,deck}.ts'], 'bildeplanen, seriebriefen og deponeringen prøves også i nettleseren'),
  area([], ['src/agent/**'], 'agent-API-ets operasjoner prøves av enhetstestene; appen bruker dem nesten ikke'),
  area(['tema'], [
    'src/ui/editor/theme/**',
    'src/ui/editor/Theme*',
    'src/ui/editor/{FontPicker,LogoHandles,ContrastBadge}.tsx',
    'src/ui/editor/{themeTemplates,useThemeTemplateEdit,fontChoice,logoUpload,colorInheritance,headingPreview}.ts',
    'src/ui/components/{fill,gradient,mesh,surface}/**',
    'src/ui/components/{ColorPicker,customColor}.tsx',
    'src/ui/mesh/**',
    'src/ui/{fonts,fontSamples,useWebFonts}.ts',
    'src/domain/mesh/**',
    'src/domain/{accentPills,boxShadow,color,designAdvice,fill,fillWarnings,fontCatalogue,fontSearch,fonts,gradient,gradientEdit,gradientLibrary,logo,meshEdit,meshFill,meshRaster,surfaceContrast,surfaceEffect,themeTemplate,svg}.ts',
    'src/domain/fontCatalogue.json',
    'src/state/{appearance,defaultTheme,gradientLibrary}.ts',
  ]),
  area(['presentasjon'], [
    'src/ui/present/**',
    'src/ui/editor/keyframes/**',
    'src/ui/editor/{TransitionGroup,SlideStartGroup}.tsx',
    'src/domain/keyframes/**',
    'src/domain/commands/{keyframes,keyframeShortcuts,keyframePresets}.ts',
    'src/domain/{presentation,contentNames,nameList,transitions,slideStart,deckSlides,referenceSlides,slideChanges}.ts',
  ]),
  area(['mobil'], ['src/ui/editor/compact/**', 'src/ui/editor/shell/**', 'src/ui/workspace/**']),
  area(['bibliotek'], ['src/ui/library/**', 'src/state/libraryActions.ts']),
  area(['media'], [
    'src/ui/video/**',
    'src/ui/interactive/**',
    'src/ui/editor/{Video,Image,Interactive,NewInteractive,EditableImage,Files,UnusedFiles,SlaidsImage}*',
    'src/ui/editor/{zoneImage,placeStoredAsset}.ts',
    'src/domain/{asset,image,video,vimeo,youtube,googleDrive,interactive}*',
    'src/state/{asset,image,interactive,pasteAssets,fileCleanup}*',
  ]),
  area(['eksport'], ['src/ui/export/**']),
  area(['deling', 'redigering'], ['src/ui/editor/ShareToggle.tsx']),
  area(['redigering', 'bibliotek'], ['src/{main,App}.tsx']),
  // Felles byggeklosser (dialoger, menyer, ikoner, meldinger, innstillinger …)
  // brukes av mange områder, og hvilke endrer seg stadig. Uklar rekkevidde gir
  // bredere kontroll: alle områdegruppene, uten å kartlegge hvem som importerer hva.
  area(AREAS, ['src/ui/components/**', 'src/state/**'], 'felles byggeklosser som flere områder bruker'),
  area(['redigering'], [
    'src/ui/editor/**',
    'src/ui/format.ts',
    'src/domain/commands/**',
    'src/domain/{autocorrect,citationStyle,ideas,metrics,references,result,testDecks,testImages,userSettings}.ts',
  ]),
]

function area(areas, globs, why = '') {
  return { areas, globs, why, patterns: globs.map(globToRegExp) }
}

/**
 * Et filmønster som regulært uttrykk: `*` er alt unntatt `/`, `**` er null
 * eller flere mapper, `{a,b}` er ett av alternativene (som selv kan ha `*`).
 */
export function globToRegExp(glob) {
  return new RegExp(`^${globBody(glob)}$`)
}

function globBody(glob) {
  let out = ''
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i]
    if (char === '*' && glob[i + 1] === '*') {
      i++
      if (glob[i + 1] === '/') {
        i++
        out += '(?:.*/)?'
      } else {
        out += '.*'
      }
    } else if (char === '*') {
      out += '[^/]*'
    } else if (char === '{') {
      const end = glob.indexOf('}', i)
      out += `(?:${glob.slice(i + 1, end).split(',').map(globBody).join('|')})`
      i = end
    } else {
      out += char.replace(/[.+?^$()|[\]\\]/g, '\\$&')
    }
  }
  return out
}

const rank = (level) => LEVELS.indexOf(level)
const highest = (levels) => levels.reduce((a, b) => (rank(b) > rank(a) ? b : a), LEVELS[0])
const unique = (items) => [...new Set(items)].sort()

/**
 * Nivået, slaget, områdene og driftseffekten til én fil.
 *
 * `docsImported`: kode i appen importerer dokumentasjon, så et dokument kan
 * havne i appen; da er dokumentasjon vanlig appkode.
 */
export function classifyFile(file, { docsImported = false } = {}) {
  let found = RULES.find((candidate) => candidate.patterns.some((pattern) => pattern.test(file))) ?? UNKNOWN
  if (found.kind === 'dokumentasjon' && docsImported) {
    found = {
      ...found,
      level: 'moderat',
      kind: 'app',
      why: 'dokumentasjon, men kode i appen importerer dokumentasjon',
      drift: true,
      areas: [],
    }
  }
  const result = { file, level: found.level, kind: found.kind, why: found.why, drift: found.drift, visual: found.visual, areas: [] }
  if (found.level !== 'moderat') return result
  if (found.areas) return { ...result, areas: found.areas }

  const mapped = AREA_RULES.find((candidate) => candidate.patterns.some((pattern) => pattern.test(file)))
  if (!mapped) {
    return {
      ...result,
      level: 'høy',
      kind: 'felleskode',
      why: 'appkode uten områdegruppe: rekkevidden er uklar, så hele suiten kjøres',
    }
  }
  return { ...result, areas: mapped.areas }
}

/**
 * Om endringen påvirker det Vercel bygger og serverer.
 *
 * `files` er de avgjørende filene: de som har driftseffekt, eller ingen når
 * endringen ikke har det. En tom endring regnes som usikker og har effekt.
 */
export function runtimeEffect(changedFiles, options = {}) {
  if (changedFiles.length === 0) return { effect: true, files: [] }
  const files = changedFiles.filter((file) => classifyFile(file, options).drift)
  return { effect: files.length > 0, files }
}

// ---------------------------------------------------------------------------
// Planen
// ---------------------------------------------------------------------------

/** Om en sti er en kildefil lint og typesjekk ser på. */
const isScript = (file) => /\.(?:[cm]?[jt]sx?)$/.test(file)

/** Et uttrykk for `--grep` som treffer en spesifikasjonsfil i testens fulle tittel. */
export function specPattern(file) {
  const name = file.replace(/^e2e\//, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return `(?:^| )${name}(?: |$)`
}

/** Et uttrykk for `--grep` som treffer en tagg og ikke en lengre tagg med samme begynnelse. */
export function tagPattern(tag) {
  return `${tag}(?![\\w-])`
}

/**
 * Planen for en PR (eller én commit på `main`) ut fra de endrede filene.
 *
 * `lookups` er det som må slås opp i repoet, gjort på forhånd så denne er ren:
 * - `readers[fil]`: enhetstestene som leser filen som tekst (dokumenter, stilark,
 *   testfiler), og de som importerer en hjelpefil for nettlesertestene;
 * - `specUsers[fil]`: nettleserspesifikasjonene som bruker en hjelpefil;
 * - `visualSpecs`: spesifikasjonene med de visuelle testene;
 * - `docsImported`: om kode i appen importerer dokumentasjon;
 * - `deleted`: endrede filer som ikke finnes lenger (de kjøres ikke, men teller
 *   med i nivået).
 */
export function planChanges(changedFiles, lookups = {}) {
  const { readers = {}, specUsers = {}, visualSpecs = [], docsImported = false, deleted = [] } = lookups
  const present = (file) => !deleted.includes(file)

  if (changedFiles.length === 0) {
    return fullPlan({
      level: 'høy',
      decisive: [],
      areas: [],
      reasons: ['Fant ingen endrede filer, så det er uklart hva som er endret. Alt kjøres.'],
    })
  }

  const files = changedFiles.map((file) => classifyFile(file, { docsImported }))
  const level = highest(files.map((file) => file.level))
  const decisive = files.filter((file) => file.level === level).map(({ file, why }) => ({ file, why }))
  const areas = AREAS.filter((name) => files.some((file) => file.areas.includes(name)))
  const of = (...kinds) => files.filter((file) => kinds.includes(file.kind)).map((file) => file.file)

  if (level === 'høy') return fullPlan({ level, decisive, areas, reasons: [] })

  // Enhetstestene som er endret, og de som leser endrede filer som tekst.
  const unitTests = unique([
    ...of('enhetstest'),
    ...files.flatMap((file) => readers[file.file] ?? []),
  ]).filter(present)

  // Nettleserspesifikasjonene som er endret eller bruker en endret hjelpefil,
  // og de som eier et endret referansebilde.
  const specs = unique([
    ...of('nettlesertest'),
    ...of('nettleserstøtte').flatMap((file) => specUsers[file] ?? []),
    ...of('referansebilde').map((file) => file.replace(/-snapshots\/.*$/, '')),
  ]).filter(present)
  const visual = files.some((file) => file.visual) || specs.some((spec) => visualSpecs.includes(spec))
  const core = level === 'moderat' || of('stil').length > 0
  const typed = of('enhetstest', 'nettlesertest', 'nettleserstøtte').filter(isScript).filter(present)
  // En slettet test eller hjelpefil kan ha brukere igjen: typesjekken finner dem.
  const removedTests = of('enhetstest', 'nettlesertest', 'nettleserstøtte').some((file) => !present(file))
  const lintSetup = of('lintoppsett').length > 0

  const tester =
    level === 'moderat'
      ? FULL_TESTER
      : testerSteps({
          typecheck: typed.length > 0 || lintSetup || removedTests,
          lint: lintSetup ? 'alt' : typed,
          unit: unitTests,
          build: of('stil').length > 0,
        })

  const e2e = selection({ core, areas, specs: unique([...specs, ...(visual ? visualSpecs : [])]), visual })

  const reasons = []
  if (level === 'ingen') {
    reasons.push(
      'Bare dokumentasjon uten driftseffekt er endret: appen, agent-API-et og testene er de samme, så typesjekk, lint, bygg og nettlesertester trengs ikke.',
    )
  } else if (level === 'lav') {
    reasons.push(
      'Ingen appkode utenom stilark er endret, så bare kontrollene endringen kan påvirke, kjøres: de endrede testene, testene som leser de endrede filene, og typesjekk, lint, bygg og visuelle tester der de er relevante.',
    )
  } else {
    reasons.push(
      'Ordinær appkode er endret, men ingen sentral geometri, tegning, datamodell, lagring, tilgang, server eller oppsett. Nettlesertestene er den faste kjernen og områdegruppene filene hører til; hele suiten kjøres hver natt.',
    )
  }
  return { level, decisive, areas, tester, e2e, reasons }
}

/**
 * Stegene i «Tester». `lint` og `unit` er `'alt'`/`'alle'` eller en liste
 * filer; `runLint` og `runUnit` sier om steget kjøres, så arbeidsflyten slipper
 * å tolke listene.
 */
function testerSteps({ full = false, typecheck = false, lint = [], unit = [], build = false }) {
  const runLint = lint === 'alt' || lint.length > 0
  const runUnit = unit === 'alle' || unit.length > 0
  return { full, install: typecheck || runLint || runUnit || build, typecheck, lint, runLint, unit, runUnit, build }
}

const FULL_TESTER = testerSteps({ full: true, typecheck: true, lint: 'alt', unit: 'alle', build: true })

function fullPlan({ level, decisive, areas, reasons }) {
  return {
    level,
    decisive,
    areas,
    tester: FULL_TESTER,
    e2e: fullSuite(),
    reasons,
  }
}

/** Hele nettlesersuiten med de visuelle testene, delt på flere runnere. */
function fullSuite() {
  return { mode: 'full', grep: '', visual: true, update: false, shards: shardList(FULL_SUITE_SHARDS), selected: [] }
}

function shardList(count) {
  return Array.from({ length: count }, (_, index) => index + 1)
}

/**
 * Et utvalg av nettlesertestene som ett `--grep`-uttrykk: kjernen, områdene og
 * enkeltfiler, som union.
 *
 * Antall runnere er et grovt overslag: kjernen, hver områdegruppe og de visuelle
 * testene tar hver omtrent et par minutter, og én runner tar to slike grupper
 * før oppstarten (installasjon og bygg) ikke lenger er det som tar tid.
 */
export function selection({ core, areas, specs, visual }) {
  const parts = [
    ...(core ? [tagPattern(CORE_TAG)] : []),
    ...areas.map((name) => tagPattern(areaTag(name))),
    ...specs.map(specPattern),
  ]
  if (parts.length === 0) {
    return { mode: 'none', grep: '', visual: false, update: false, shards: [], selected: [] }
  }
  const groups = (core ? 1 : 0) + areas.length + (visual ? 1 : 0) + Math.ceil(specs.length / 10)
  const shards = Math.min(FULL_SUITE_SHARDS, Math.max(1, Math.ceil(groups / 2)))
  const selected = [
    ...(core ? [`kjernen (\`${CORE_TAG}\`)`] : []),
    ...areas.map((name) => `\`${areaTag(name)}\``),
    ...specs.map((spec) => `\`${spec}\``),
  ]
  return { mode: 'selection', grep: parts.join('|'), visual, update: false, shards: shardList(shards), selected }
}

/** Det samme som en vanlig PR-kjøring, men uten noe å kjøre. */
function nothing(reasons, extra = {}) {
  return {
    level: null,
    decisive: [],
    areas: [],
    tester: testerSteps({}),
    e2e: { mode: 'none', grep: '', visual: false, update: false, shards: [], selected: [] },
    reasons,
    ...extra,
  }
}

/**
 * Planen for en kjøring, ut fra arbeidsflyten, hendelsen og det som er slått opp.
 *
 * `facts.changes` er planen for de endrede filene (`planChanges`), eller `null`
 * når den ikke kan regnes ut; da kjøres alt.
 */
export function decide({ workflow, event, suite, changes, testedMarker, passedNightly }) {
  if (workflow === 'tester' && event === 'push' && testedMarker) {
    return nothing([
      `Nøyaktig samme kode (samme Git-tre) besto fullstendig typesjekk, lint, enhetstester og bygg i ` +
        `PR-kjøringen ${testedMarker.workflow_run.id}. Den kjøres ikke en gang til.`,
    ])
  }

  if (workflow === 'nettlesertester') {
    if (event === 'schedule' && passedNightly) {
      return nothing([
        `Hele suiten besto allerede på denne commiten i nattkjøringen ${passedNightly.id} ` +
          `(${passedNightly.html_url}). Ingenting er endret siden.`,
      ])
    }
    if (event === 'workflow_dispatch' && suite === 'pr') {
      return { ...nothing(['Startet for hånd med `suite: pr`: den faste kjernen.']), e2e: selection({ core: true, areas: [], specs: [], visual: false }) }
    }
    if (event === 'workflow_dispatch' && suite === 'referansebilder') {
      return {
        ...nothing(['Startet for hånd med `suite: referansebilder`: de visuelle referansebildene tas på nytt.']),
        e2e: { mode: 'update', grep: '', visual: true, update: true, shards: [1], selected: [] },
      }
    }
    if (event !== 'pull_request') {
      return { ...fullPlan({ level: null, decisive: [], areas: [], reasons: ['Hele suiten, med de visuelle testene.'] }) }
    }
  }

  if (changes) return changes
  return fullPlan({
    level: 'høy',
    decisive: [],
    areas: [],
    reasons: ['Endringen kunne ikke avgrenses sikkert (for eksempel et push med flere commiter), så alt kjøres.'],
  })
}

// ---------------------------------------------------------------------------
// Sammendraget
// ---------------------------------------------------------------------------

const LEVEL_TEXT = {
  ingen: 'ingen (dokumentasjon uten driftseffekt)',
  lav: 'lav',
  moderat: 'moderat',
  høy: 'høy',
}

function list(items, empty = 'ingen') {
  return items.length === 0 ? empty : items.join(', ')
}

function shortList(items, max = 8) {
  const shown = items.slice(0, max).map((item) => `\`${item}\``)
  return items.length > max ? `${shown.join(', ')} og ${items.length - max} til` : shown.join(', ')
}

/** Jobbsammendraget i Markdown: nivå, avgjørende filer, hva som kjørte og hvorfor resten ikke trengtes. */
export function summary(workflow, plan) {
  const out = []
  if (plan.level) {
    out.push(`## Risikonivå: ${LEVEL_TEXT[plan.level]}`, '')
    if (plan.decisive.length > 0) {
      out.push('Avgjort av:', '')
      for (const { file, why } of plan.decisive.slice(0, 10)) out.push(`- \`${file}\`: ${why}`)
      if (plan.decisive.length > 10) out.push(`- og ${plan.decisive.length - 10} filer til på samme nivå`)
      out.push('')
    }
    if (plan.areas.length > 0) out.push(`Områder: ${plan.areas.map((name) => `\`${areaTag(name)}\``).join(', ')}`, '')
  } else {
    out.push('## Plan', '')
  }

  if (workflow === 'tester') {
    const t = plan.tester
    if (t.full) {
      out.push('**Kjøres:** fullstendig typesjekk, lint, alle enhetstester og bygg.')
    } else if (!t.install) {
      out.push('**Kjøres:** ingenting.')
    } else {
      const parts = []
      if (t.typecheck) parts.push('typesjekk')
      if (t.lint === 'alt') parts.push('lint av hele repoet')
      else if (t.runLint) parts.push(`lint av ${shortList(t.lint)}`)
      if (t.runUnit) parts.push(`enhetstestene ${shortList(t.unit)}`)
      if (t.build) parts.push('bygg')
      out.push(`**Kjøres:** ${list(parts)}.`)
      const skipped = []
      if (!t.typecheck) skipped.push('typesjekk')
      if (t.lint !== 'alt') skipped.push(t.runLint ? 'lint av resten' : 'lint')
      skipped.push(t.runUnit ? 'de andre enhetstestene' : 'enhetstestene')
      if (!t.build) skipped.push('bygg')
      out.push(`**Kjøres ikke:** ${list(skipped)}. Dette er en begrenset kontroll; den merkes ikke som fullstendig testet.`)
    }
  } else {
    const e = plan.e2e
    if (e.mode === 'full') {
      out.push(`**Kjøres:** hele nettlesersuiten med de visuelle testene, delt på ${e.shards.length} runnere.`)
    } else if (e.mode === 'update') {
      out.push('**Kjøres:** de visuelle testene, som tar referansebildene på nytt.')
    } else if (e.mode === 'none') {
      out.push('**Kjøres:** ingen nettlesertester.')
    } else {
      out.push(`**Kjøres:** ${list(e.selected)}${e.visual ? ', med de visuelle testene' : ''}, på ${e.shards.length} runner${e.shards.length > 1 ? 'e' : ''}.`)
      out.push('**Kjøres ikke:** resten av suiten. Den kjøres hver natt på `main` og kan startes for hånd (`suite: full`).')
    }
  }
  if (plan.reasons.length > 0) out.push('', ...plan.reasons)
  return `${out.join('\n')}\n`
}

// ---------------------------------------------------------------------------
// Oppslag i repoet og GitHub
// ---------------------------------------------------------------------------

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim()
}

function lines(text) {
  return text.split('\n').filter(Boolean)
}

/** `git grep -l`, med tomt svar når ingenting passer. */
function grepFiles(args) {
  try {
    return lines(git('grep', '-l', ...args))
  } catch (error) {
    if (error.status === 1) return []
    throw error
  }
}

/**
 * Filene som er endret mellom to commiter.
 *
 * Uten gjenkjenning av omdøping: ellers ville en kodefil omdøpt til `.md` bare
 * vises med det nye navnet, og endringen se ut som ren dokumentasjon.
 */
export function changedFilesBetween(from, to) {
  return lines(git('diff', '--name-only', '--no-renames', from, to))
}

const TEST_FILES = ['*.test.ts', '*.test.tsx']

/**
 * Om kode som havner i appen eller agent-API-et, importerer dokumentasjon.
 * Testfiler, nettlesertester og skript bygges ikke inn, så de teller ikke.
 */
function findDocsImported() {
  return (
    grepFiles([
      '-E',
      String.raw`(from|import\(?)\s*['"][^'"]*(\.md|/docs/)[^'"]*['"]`,
      '--',
      'src',
      'api',
      '*.html',
      ...TEST_FILES.map((pattern) => `:!${pattern}`),
    ]).length > 0
  )
}

/** Navn som enhetstester kan bruke på en fil: grunnnavnet, og konstanter med stien som verdi. */
function namesOf(file) {
  const base = file.split('/').pop()
  const constants = grepFiles(['-F', `'${file}'`, '--', 'src', 'api', ...TEST_FILES.map((p) => `:!${p}`)]).flatMap(
    (source) =>
      [...readFileSync(source, 'utf8').matchAll(/export const (\w+)\s*=\s*['"]([^'"]+)['"]/g)]
        .filter((match) => match[2] === file)
        .map((match) => match[1]),
  )
  return [base, ...constants]
}

/**
 * Enhetstestene som leser en fil som tekst: de som nevner den ved navn (eller
 * en konstant med stien), og de som går gjennom alle filer med samme endelse
 * (`'.css'`, `'.md'`, `'.spec.ts'`).
 */
function findReaders(file) {
  const base = file.split('/').pop()
  const extension = base.includes('.') ? base.slice(base.indexOf('.')) : ''
  const needles = [...namesOf(file), ...(extension ? [`'${extension}'`, `"${extension}"`] : [])]
  return unique(needles.flatMap((needle) => grepFiles(['-F', needle, '--', ...TEST_FILES])))
}

/**
 * Testene som bruker en hjelpefil i `e2e/`, også gjennom andre hjelpefiler:
 * nettleserspesifikasjonene, og enhetstestene som importerer den. Importen har
 * ingen filendelse, så `findReaders` finner ikke enhetstestene.
 */
function findSupportUsers(file) {
  const seen = new Set([file])
  const queue = [file]
  const specs = new Set()
  const unitTests = new Set()
  while (queue.length > 0) {
    const path = queue.shift().replace(/\.ts$/, '')
    for (const test of grepFiles(['-F', '-e', `${path}'`, '-e', `${path}"`, '--', ...TEST_FILES])) unitTests.add(test)
    for (const user of grepFiles(['-F', path.split('/').pop(), '--', 'e2e'])) {
      if (seen.has(user)) continue
      seen.add(user)
      if (/^e2e\/[^/]+\.spec\.ts$/.test(user)) specs.add(user)
      else if (/\.ts$/.test(user)) queue.push(user)
    }
  }
  return { specs: [...specs].sort(), unitTests: [...unitTests].sort() }
}

/** Spesifikasjonene med de visuelle testene: de som slås på med `SLAIDS_VISUAL`. */
function findVisualSpecs() {
  return grepFiles(['-F', 'SLAIDS_VISUAL', '--', 'e2e/*.spec.ts'])
}

/** Alt `planChanges` trenger fra repoet, for disse filene. */
export function lookUpRepo(changedFiles) {
  const kinds = new Map(changedFiles.map((file) => [file, classifyFile(file).kind]))
  const readable = new Set(['dokumentasjon', 'stil', 'nettlesertest', 'nettleserstøtte', 'referansebilde'])
  const support = new Map(changedFiles.filter((file) => kinds.get(file) === 'nettleserstøtte').map((file) => [file, findSupportUsers(file)]))
  return {
    deleted: changedFiles.filter((file) => !existsSync(file)),
    docsImported: findDocsImported(),
    visualSpecs: findVisualSpecs(),
    readers: Object.fromEntries(
      changedFiles
        .filter((file) => readable.has(kinds.get(file)))
        .map((file) => [file, unique([...findReaders(file), ...(support.get(file)?.unitTests ?? [])])]),
    ),
    specUsers: Object.fromEntries([...support].map(([file, { specs }]) => [file, specs])),
  }
}

/** Planen for endringen fra `from` til `to`. */
export function planBetween(from, to) {
  const files = changedFilesBetween(from, to)
  return planChanges(files, lookUpRepo(files))
}

/** Prefikset på markørartefaktet en fullstendig PR-kjøring av «Tester» laster opp. */
export const TESTED_TREE_PREFIX = 'testet-tre-'

/** Navnet på markøren for et gitt Git-tre. */
export function testedTreeArtifact(tree) {
  return `${TESTED_TREE_PREFIX}${tree}`
}

/**
 * Et artefakt fra en tidligere kjøring som viser at treet er testet.
 *
 * Bare artefakter fra dette repoet teller: en PR fra en fork kjører sin egen
 * versjon av arbeidsflyten og kunne ellers laste opp en markør uten å ha
 * kjørt testene. Et utløpt artefakt teller ikke heller.
 */
export function trustedMarker(artifacts, repositoryId) {
  return (
    artifacts.find(
      (artifact) =>
        !artifact.expired &&
        artifact.workflow_run?.repository_id === repositoryId &&
        artifact.workflow_run?.head_repository_id === repositoryId,
    ) ?? null
  )
}

async function github(path, env) {
  const response = await fetch(`${env.GITHUB_API_URL ?? 'https://api.github.com'}${path}`, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      'x-github-api-version': '2022-11-28',
    },
  })
  if (!response.ok) throw new Error(`GitHub svarte ${response.status} på ${path}`)
  return response.json()
}

/**
 * Endringen en kjøring skal kontrollere, eller `null` når den ikke kan avgrenses.
 *
 * På en PR er HEAD flettecommiten og første forelder `main`, så forskjellen er
 * hele PR-en. Et push til `main` avgrenses bare når det er én commit (en
 * sammenslått PR): da er forelderen det `main` var før. Ellers kjøres alt.
 */
function changesFor(event, env) {
  if (event === 'pull_request') return planBetween('HEAD^1', 'HEAD')
  if (event === 'push' && env.GITHUB_EVENT_PATH) {
    const { before } = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
    if (before && before === git('rev-parse', 'HEAD^1')) return planBetween('HEAD^1', 'HEAD')
  }
  return null
}

async function lookUp(workflow, env) {
  const repo = env.GITHUB_REPOSITORY
  const event = env.GITHUB_EVENT_NAME
  const facts = { workflow, event, suite: env.SUITE ?? '', changes: null, testedMarker: null, passedNightly: null }

  if (workflow === 'tester' && event === 'push') {
    const tree = git('rev-parse', 'HEAD^{tree}')
    const name = encodeURIComponent(testedTreeArtifact(tree))
    const [{ artifacts }, { id: repositoryId }] = await Promise.all([
      github(`/repos/${repo}/actions/artifacts?name=${name}&per_page=20`, env),
      github(`/repos/${repo}`, env),
    ])
    facts.testedMarker = trustedMarker(artifacts, repositoryId)
  }

  if (workflow === 'nettlesertester' && event === 'schedule') {
    const { workflow_runs: runs } = await github(
      `/repos/${repo}/actions/workflows/e2e.yml/runs?event=schedule&status=success` +
        `&head_sha=${env.GITHUB_SHA}&per_page=1`,
      env,
    )
    facts.passedNightly = runs.find((run) => String(run.id) !== env.GITHUB_RUN_ID) ?? null
  }

  if (!facts.testedMarker && (event === 'pull_request' || event === 'push')) facts.changes = changesFor(event, env)
  return facts
}

// ---------------------------------------------------------------------------
// Kommandoene
// ---------------------------------------------------------------------------

/**
 * En filsti som argument: med `./` foran, så et filnavn som begynner med `-`
 * aldri kan leses som et valg.
 */
const asPath = (file) => `./${file}`

/** Kommandoen et steg i planen kjører, som en liste argumenter (ingen skall). */
export function commandFor(step, plan, env = {}) {
  if (step === 'lint') {
    const { lint } = plan.tester
    return lint === 'alt' ? ['npx', 'eslint', '.'] : ['npx', 'eslint', ...lint.map(asPath)]
  }
  if (step === 'enhetstester') {
    const { unit } = plan.tester
    return unit === 'alle' ? ['npx', 'vitest', 'run'] : ['npx', 'vitest', 'run', ...unit.map(asPath)]
  }
  if (step === 'nettlesertester') {
    const { e2e } = plan
    if (e2e.update) return ['npx', 'playwright', 'test', 'visual', '--update-snapshots=all']
    const shard = Number(env.SHARD ?? 1)
    const args = ['npx', 'playwright', 'test']
    if (e2e.mode === 'selection') args.push('--grep', e2e.grep)
    if (e2e.shards.length > 1) {
      args.push(...(env.TEST_LIST ? ['--test-list', env.TEST_LIST] : [`--shard=${shard}/${e2e.shards.length}`]))
      args.push('--pass-with-no-tests')
    }
    return args
  }
  throw new Error(`Ukjent steg: ${step}`)
}

/**
 * En del av en linje i en testliste som Playwright ikke leser tilbake slik den
 * står: tegnene den deler linja på, linjeskift (lista leses linje for linje), og
 * mellomrom først eller sist (hver del trimmes før den sammenlignes).
 */
const UNLISTABLE_PART = /[›>\r\n]|^\s|\s$/

/** Testene i JSON-rapporten fra `playwright test --list --reporter=json`, i rekkefølge. */
function listedTests(report) {
  const tests = []
  const walk = (suite, titles) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) tests.push({ project: test.projectName, file: spec.file, titles: [...titles, spec.title] })
    }
    // En anonym `test.describe(() => …)` har ingen tittel, og Playwright tar den
    // ikke med i tittelstien en linje i testlista sammenlignes med.
    for (const child of suite.suites ?? []) walk(child, child.title ? [...titles, child.title] : titles)
  }
  for (const fileSuite of report.suites ?? []) walk(fileSuite, [])
  return tests
}

/** Linja for én test i en testliste. */
function testListLine(test) {
  return [`[${test.project}]`, test.file, ...test.titles].join(' › ')
}

/**
 * Kan hver test stå som sin egen linje, slik at linja treffer den og bare den?
 * Playwright lar en linje treffe alle tester hvis tittelsti begynner med den, så
 * en test kan ikke ha samme sti som en annen, eller som begynnelsen på en annens
 * (`test('x')` ved siden av `test.describe('x')`).
 */
function listable(tests) {
  const paths = tests.map((test) => [test.project, test.file, ...test.titles])
  const emptyTitle = ([, , ...titles]) => titles.some((title) => !title)
  if (paths.some((path) => path.some((part) => UNLISTABLE_PART.test(part)) || emptyTitle(path))) return false
  const keys = new Set()
  for (const path of paths) {
    const key = JSON.stringify(path)
    if (keys.has(key)) return false
    keys.add(key)
  }
  return paths.every((path) => path.slice(3).every((_, index) => !keys.has(JSON.stringify(path.slice(0, 3 + index)))))
}

/**
 * Testene én runner skal kjøre når utvalget deles på flere: hver n-te test i
 * rekkefølgen Playwright lister dem, som linjer i en testliste (`--test-list`).
 *
 * Playwrights egen `--shard` gir hver runner en sammenhengende bit av lista med
 * like mange tester, og de tunge filene havnet da på samme runner (11 mot 6 min
 * i samme kjøring). Når testene deles ut på omgang, fordeles hver fil, også de
 * tunge, på alle runnerne. Testene er uavhengige av hverandre (ingen
 * `serial`, `beforeAll` eller delt tilstand mellom tester i en fil).
 *
 * `report` er JSON-rapporten fra `playwright test --list --reporter=json`.
 * Svarer `null` når en test ikke kan stå som sin egen linje i en testliste; da
 * bruker alle runnerne `--shard`, siden alle lister de samme testene.
 */
export function shardTestList(report, shard, total) {
  const tests = listedTests(report)
  if (!listable(tests)) return null
  return tests
    .filter((_, index) => index % total === shard - 1)
    .map(testListLine)
}

/** JSON-rapporten fra å liste nettlesertestene med disse argumentene; feiler listingen, feiler steget. */
function listTests(extra) {
  const listed = spawnSync('npx', ['playwright', 'test', '--list', '--reporter=json', ...extra], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
  if (listed.status !== 0) {
    throw new Error(`Kunne ikke liste nettlesertestene (status ${listed.status}): ${listed.stderr}`)
  }
  return JSON.parse(listed.stdout)
}

/**
 * Lager testlista for denne runneren, eller `null` når `--shard` skal brukes
 * (bare én runner, nye referansebilder, eller en test som ikke kan stå i en
 * testliste, som alle runnerne ser likt).
 *
 * Ingen reserve per runner: bytter én runner fordelingsmåte mens de andre ikke
 * gjør det, dekker delene ikke lenger hele utvalget. Feiler listingen, eller
 * treffer lista ikke nøyaktig de testene den skal, feiler steget og runneren blir rød.
 */
function writeTestList(plan, env) {
  const { e2e } = plan
  if (e2e.update || e2e.shards.length < 2) return null
  const grep = e2e.mode === 'selection' ? ['--grep', e2e.grep] : []
  const lines = shardTestList(listTests(grep), Number(env.SHARD ?? 1), e2e.shards.length)
  if (!lines) {
    console.log('::warning::En test kan ikke stå som sin egen linje i en testliste; deler med --shard i stedet.')
    return null
  }
  const file = join(env.RUNNER_TEMP ?? tmpdir(), `nettlesertester-${env.SHARD ?? 1}.txt`)
  writeFileSync(file, `${lines.join('\n')}\n`)
  // Den siste kontrollen: lista skal gi akkurat de testene den er laget av, verken
  // færre (en linje som ikke treffer) eller flere (en linje som treffer flere).
  const selected = listedTests(listTests(['--test-list', file, ...grep])).map(testListLine).sort()
  const expected = [...lines].sort()
  if (selected.length !== expected.length || selected.some((line, index) => line !== expected[index])) {
    throw new Error(
      `Testlista for del ${env.SHARD ?? 1} treffer ${selected.length} tester, men skulle treffe ${lines.length}. Fordelingen ville mistet eller doblet tester.`,
    )
  }
  console.log(`Denne runneren kjører ${lines.length} tester (hver ${e2e.shards.length}. test i lista).`)
  return file
}

function plan(workflow, env) {
  return lookUp(workflow, env).then(decide)
}

async function makePlan(workflow, env) {
  let result
  try {
    result = await plan(workflow, env)
  } catch (error) {
    console.log(`::warning::Kunne ikke avgrense kontrollen (${error.message}). Kjører alt.`)
    result = decide({ workflow, event: env.GITHUB_EVENT_NAME, suite: env.SUITE ?? '', changes: null })
  }
  const text = summary(workflow, result)
  console.log(text)
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `plan=${JSON.stringify(result)}\n`)
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text)
}

function run(step, env) {
  const plan = JSON.parse(env.CI_PLAN)
  const testList = step === 'nettlesertester' ? writeTestList(plan, env) : null
  const [command, ...args] = commandFor(step, plan, { ...env, ...(testList ? { TEST_LIST: testList } : {}) })
  console.log(`$ ${[command, ...args].join(' ')}`)
  const result = spawnSync(command, args, { stdio: 'inherit' })
  process.exitCode = result.status ?? 1
}

/** `driftseffekt <fra> <til>`: 0 = ingen driftseffekt, 1 = driftseffekt, usikker eller feil. */
function runtimeEffectCommand(from, to) {
  try {
    const files = changedFilesBetween(from, to)
    const { effect, files: decisive } = runtimeEffect(files, { docsImported: findDocsImported() })
    if (effect) {
      console.log(
        files.length === 0
          ? 'Driftseffekt: fant ingen endrede filer, så det er uklart. Bygges.'
          : `Driftseffekt: ${shortList(decisive, 5)} påvirker det som bygges og serveres.`,
      )
      process.exitCode = 1
    } else {
      console.log(`Ingen driftseffekt: bare ${shortList(files, 5)} er endret.`)
      process.exitCode = 0
    }
  } catch (error) {
    console.log(`Driftseffekt: kunne ikke avgjøre (${error.message}). Bygges.`)
    process.exitCode = 1
  }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  const env = process.env
  if (command === 'tester' || command === 'nettlesertester') return makePlan(command, env)
  if (command === 'utfør') return run(rest[0], env)
  if (command === 'driftseffekt') return runtimeEffectCommand(rest[0], rest[1])
  throw new Error('Bruk: node scripts/ci-plan.mjs tester|nettlesertester | utfør <steg> | driftseffekt <fra> <til>')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main()
}
