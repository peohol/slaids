// @vitest-environment node
/**
 * `scripts/ci-plan.mjs`: hvor mye en CI-kjøring kontrollerer, og når den kan
 * vise til en kontroll som allerede er gjort.
 *
 * Regelen er asymmetrisk med vilje. Å kjøre en kontroll én gang for mye koster
 * minutter; å hoppe over en som trengtes, slipper utestet kode inn på `main`.
 * Testene under holder derfor hver innsnevring til nøyaktig sitt tilfelle, og
 * sjekker at det risikofylte og det ukjente alltid får alt.
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AREA_RULES,
  AREAS,
  CORE_TAG,
  FULL_SUITE_SHARDS,
  RULES,
  areaTag,
  classifyFile,
  commandFor,
  decide,
  globToRegExp,
  lookUpRepo,
  planChanges,
  runtimeEffect,
  shardTestList,
  specPattern,
  summary,
  tagPattern,
  testedTreeArtifact,
  trustedMarker,
  type MarkerArtifact,
  type Plan,
} from './ci-plan.mjs'

const SCRIPT = join(process.cwd(), 'scripts', 'ci-plan.mjs')
const REPO_ID = 42

function marker(overrides: Partial<MarkerArtifact> = {}): MarkerArtifact {
  return {
    name: testedTreeArtifact('abc'),
    expired: false,
    workflow_run: { id: 7, repository_id: REPO_ID, head_repository_id: REPO_ID },
    ...overrides,
  }
}

const NIGHT = { id: 9, html_url: 'https://github.com/x/y/actions/runs/9' }

/** Filer i repoet, slik Git ser dem. */
const trackedFiles = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean)

describe('globToRegExp', () => {
  it('skiller mellom én mappe, mange mapper og alternativer', () => {
    expect(globToRegExp('src/*.ts').test('src/a.ts')).toBe(true)
    expect(globToRegExp('src/*.ts').test('src/ui/a.ts')).toBe(false)
    expect(globToRegExp('src/**').test('src/ui/editor/a.ts')).toBe(true)
    expect(globToRegExp('**/*.md').test('README.md')).toBe(true)
    expect(globToRegExp('**/*.md').test('docs/ux/a.md')).toBe(true)
    expect(globToRegExp('src/{a,b*}.ts').test('src/bc.ts')).toBe(true)
    expect(globToRegExp('src/{a,b*}.ts').test('src/c.ts')).toBe(false)
    expect(globToRegExp('index.html').test('prototypes/x/index.html')).toBe(false)
  })
})

describe('classifyFile', () => {
  const level = (file: string) => classifyFile(file).level

  it('gir dokumentasjon nivået ingen og ingen driftseffekt', () => {
    for (const file of ['README.md', 'AGENTS.md', 'docs/E2E_CI.md', 'docs/ux/bilde.png', '.github/pull_request_template.md']) {
      expect(classifyFile(file)).toMatchObject({ level: 'ingen', drift: false })
    }
  })

  it('regner dokumentasjon som appkode når appen importerer dokumentasjon', () => {
    expect(classifyFile('docs/hjelp.md', { docsImported: true })).toMatchObject({ level: 'moderat', drift: true })
  })

  it('gir tester og referansebilder nivået lav uten driftseffekt', () => {
    for (const file of [
      'src/domain/layout.test.ts',
      'src/ui/editor/Inspector.test.tsx',
      'e2e/zones.spec.ts',
      'e2e/helpers.ts',
      'e2e/visual-chrome.spec.ts-snapshots/inspector-nested-split-1600-chromium-linux.png',
    ]) {
      expect(classifyFile(file)).toMatchObject({ level: 'lav', drift: false })
    }
  })

  it('gir alltid nivået høy til det risikofylte', () => {
    const risky = [
      // Sentral geometri og soneredigering
      'src/domain/geometry.ts',
      'src/domain/layout.ts',
      'src/domain/fit.ts',
      'src/domain/commands/layout.ts',
      'src/ui/editor/ZoneOverlay.tsx',
      'src/state/measure.tsx',
      // Tegning, PDF og server
      'src/ui/slide/SlideView.tsx',
      'src/styles/slide.css',
      'src/render/preview.ts',
      'src/export/deckPdf.ts',
      'src/server/mcp/tools.ts',
      'api/agent/v1.ts',
      // Datamodell og persistens
      'src/domain/types.ts',
      'src/domain/schema.ts',
      'src/domain/migrations.ts',
      'src/domain/keyframes/model.ts',
      'src/state/store.ts',
      'src/persistence/supabaseRepository.ts',
      // Innlogging, tilgang og deling
      'src/supabase/client.ts',
      'src/ui/auth/LoginView.tsx',
      'src/ui/share/SharedPresentationView.tsx',
      'src/sharing/shareClient.ts',
      'src/agent/operations/sharing.ts',
      'src/routing.ts',
      // Database, avhengigheter, bygg og CI
      'supabase/migrations/20261204100000_slaids_font_preferences.sql',
      'supabase/functions/slaids-share/index.ts',
      'package.json',
      'package-lock.json',
      'vercel.json',
      'vite.config.ts',
      'scripts/appVersionPlugin.ts',
      '.github/workflows/test.yml',
      'scripts/ci-plan.mjs',
      'scripts/deploy-migrations.sh',
      'playwright.config.ts',
    ]
    for (const file of risky) expect({ file, level: level(file) }).toEqual({ file, level: 'høy' })
  })

  it('gir en ukjent fil nivået høy og driftseffekt', () => {
    expect(classifyFile('ny-mappe/noe.ts')).toMatchObject({ level: 'høy', drift: true })
    expect(classifyFile('Dockerfile')).toMatchObject({ level: 'høy', drift: true })
  })

  it('gir appkode uten områdegruppe nivået høy, fordi rekkevidden er uklar', () => {
    expect(classifyFile('src/ny/modul.ts')).toMatchObject({ level: 'høy', kind: 'felleskode' })
  })

  it('kobler ordinær appkode til områdegruppene', () => {
    expect(classifyFile('src/ui/editor/theme/ThemeWorkspace.tsx')).toMatchObject({ level: 'moderat', areas: ['tema'] })
    expect(classifyFile('src/ui/present/PresentView.tsx').areas).toEqual(['presentasjon'])
    expect(classifyFile('src/domain/commands/keyframes.ts').areas).toEqual(['presentasjon'])
    expect(classifyFile('src/ui/editor/compact/CompactTopBar.tsx').areas).toEqual(['mobil'])
    expect(classifyFile('src/ui/library/LibraryView.tsx').areas).toEqual(['bibliotek'])
    expect(classifyFile('src/ui/video/VideoSurface.tsx').areas).toEqual(['media'])
    expect(classifyFile('src/ui/export/serverPdf.ts').areas).toEqual(['eksport'])
    expect(classifyFile('src/ui/editor/ShareToggle.tsx').areas).toEqual(['deling', 'redigering'])
    expect(classifyFile('src/ui/editor/TextToolbar.tsx').areas).toEqual(['redigering'])
    expect(classifyFile('src/agent/operations/deck.ts').areas).toEqual(['media'])
    expect(classifyFile('src/agent/operations/theme.ts')).toMatchObject({ level: 'moderat', areas: [] })
  })

  it('kjører alle områdegruppene for felles byggeklosser, som flere områder bruker', () => {
    for (const file of [
      'src/ui/components/Icon.tsx',
      'src/ui/components/Modal.tsx',
      'src/ui/components/ConfirmDialog.tsx',
      'src/ui/components/MenuButton.tsx',
      'src/ui/components/Tooltip.tsx',
      'src/ui/components/ContextMenuHost.tsx',
      'src/ui/components/controls/RangeControl.tsx',
      'src/state/toast.ts',
      'src/state/prefs.ts',
    ]) {
      expect(classifyFile(file)).toMatchObject({ level: 'moderat', areas: AREAS })
    }
    // Byggeklosser for ett område beholder sitt område, og det risikofylte er fortsatt høy.
    expect(classifyFile('src/ui/components/gradient/GradientEditor.tsx').areas).toEqual(['tema'])
    expect(classifyFile('src/state/libraryActions.ts').areas).toEqual(['bibliotek'])
    expect(classifyFile('src/state/store.ts').level).toBe('høy')
    expect(classifyFile('src/state/measure.tsx').level).toBe('høy')
  })

  it('gir et stilark utenom slidetegningen nivået lav, med visuelle tester', () => {
    expect(classifyFile('src/styles/editor.css')).toMatchObject({ level: 'lav', kind: 'stil', visual: true, drift: true })
  })

  it('har ingen regel som ikke lenger passer noen fil i repoet', () => {
    const stale = [...RULES, ...AREA_RULES].flatMap((rule) =>
      rule.globs
        .flatMap((glob) => (glob.includes('{') ? expandBraces(glob) : [glob]))
        .filter((glob) => !trackedFiles.some((file) => globToRegExp(glob).test(file))),
    )
    expect(stale).toEqual([])
  })
})

/** `a/{b,c}.ts` → `a/b.ts`, `a/c.ts`, så hvert alternativ prøves for seg. */
function expandBraces(glob: string): string[] {
  const match = /\{([^}]*)\}/.exec(glob)
  if (!match) return [glob]
  return match[1]
    .split(',')
    .flatMap((part) => expandBraces(glob.slice(0, match.index) + part + glob.slice(match.index + match[0].length)))
}

describe('runtimeEffect', () => {
  it('har ingen driftseffekt for dokumentasjon, tester og CI', () => {
    expect(runtimeEffect(['README.md', 'e2e/zones.spec.ts', 'src/a.test.ts', '.github/workflows/e2e.yml'])).toEqual({
      effect: false,
      files: [],
    })
  })

  it('har driftseffekt så snart noe som bygges, er endret, og sier hva', () => {
    expect(runtimeEffect(['README.md', 'src/ui/editor/TextToolbar.tsx'])).toEqual({
      effect: true,
      files: ['src/ui/editor/TextToolbar.tsx'],
    })
    expect(runtimeEffect(['package.json']).effect).toBe(true)
    // Et byggetillegg under scripts/ er en del av appbygget, ikke et hjelpeskript.
    expect(runtimeEffect(['scripts/appVersionPlugin.ts']).effect).toBe(true)
    expect(runtimeEffect(['scripts/appVersionPlugin.test.ts']).effect).toBe(false)
    expect(runtimeEffect(['src/styles/editor.css']).effect).toBe(true)
  })

  it('regner det ukjente og det tomme som driftseffekt', () => {
    expect(runtimeEffect(['ny-mappe/noe.ts']).effect).toBe(true)
    expect(runtimeEffect([]).effect).toBe(true)
  })
})

describe('planChanges', () => {
  const READERS = { 'docs/E2E_CI.md': ['scripts/e2eCi.test.ts'] }

  it('kjører bare enhetstestene som leser dokumentasjonen, og ingen nettlesertester', () => {
    const plan = planChanges(['docs/E2E_CI.md', 'README.md'], { readers: READERS })
    expect(plan.level).toBe('ingen')
    expect(plan.tester).toMatchObject({ full: false, install: true, typecheck: false, runLint: false, build: false })
    expect(plan.tester.unit).toEqual(['scripts/e2eCi.test.ts'])
    expect(plan.e2e.mode).toBe('none')
  })

  it('installerer ingenting når ingen test leser dokumentet', () => {
    const plan = planChanges(['AGENTS.md'])
    expect(plan.tester.install).toBe(false)
    expect(plan.e2e.mode).toBe('none')
  })

  it('kjører en endret enhetstest med typesjekk og lint av den', () => {
    const plan = planChanges(['src/domain/layout.test.ts'])
    expect(plan.level).toBe('lav')
    expect(plan.tester).toMatchObject({ typecheck: true, lint: ['src/domain/layout.test.ts'], unit: ['src/domain/layout.test.ts'], build: false })
    expect(plan.e2e.mode).toBe('none')
  })

  it('kjører de endrede nettleserspesifikasjonene og de som bruker en endret hjelpefil', () => {
    const plan = planChanges(['e2e/zones.spec.ts', 'e2e/stepsPlayer.ts'], {
      specUsers: { 'e2e/stepsPlayer.ts': ['e2e/presentation-steps.spec.ts'] },
    })
    expect(plan.level).toBe('lav')
    expect(plan.e2e.mode).toBe('selection')
    expect(plan.e2e.grep).toBe([specPattern('e2e/presentation-steps.spec.ts'), specPattern('e2e/zones.spec.ts')].join('|'))
    expect(plan.e2e.visual).toBe(false)
  })

  it('kjører den visuelle spesifikasjonen til et endret referansebilde', () => {
    const plan = planChanges(['e2e/visual-chrome.spec.ts-snapshots/a-chromium-linux.png'], {
      visualSpecs: ['e2e/visual-chrome.spec.ts', 'e2e/visual.spec.ts'],
    })
    expect(plan.e2e.visual).toBe(true)
    expect(plan.e2e.grep).toContain(specPattern('e2e/visual-chrome.spec.ts'))
    expect(plan.tester.install).toBe(false)
  })

  it('bygger, kjører kjernen og de visuelle testene ved et stilark', () => {
    const plan = planChanges(['src/styles/editor.css'], {
      readers: { 'src/styles/editor.css': ['scripts/stylesheets.test.ts'] },
      visualSpecs: ['e2e/visual.spec.ts'],
    })
    expect(plan.level).toBe('lav')
    expect(plan.tester).toMatchObject({ build: true, unit: ['scripts/stylesheets.test.ts'], typecheck: false })
    expect(plan.e2e.grep).toContain(tagPattern(CORE_TAG))
    expect(plan.e2e.grep).toContain(specPattern('e2e/visual.spec.ts'))
    expect(plan.e2e.visual).toBe(true)
  })

  it('kjører hele lintingen når lintoppsettet er endret', () => {
    expect(planChanges(['eslint.config.js']).tester).toMatchObject({ lint: 'alt', typecheck: true })
  })

  it('kjører alt i «Tester» og kjernen pluss områdene ved ordinær appkode', () => {
    const plan = planChanges(['src/ui/editor/theme/ThemeWorkspace.tsx', 'src/ui/library/LibraryView.tsx'])
    expect(plan.level).toBe('moderat')
    expect(plan.tester.full).toBe(true)
    expect(plan.areas).toEqual(['tema', 'bibliotek'])
    expect(plan.e2e.grep).toBe(
      [tagPattern(CORE_TAG), tagPattern(areaTag('tema')), tagPattern(areaTag('bibliotek'))].join('|'),
    )
  })

  it('tar med det de lavere filene krever i en blandet PR', () => {
    const plan = planChanges(['README.md', 'e2e/library.spec.ts', 'src/ui/library/LibraryView.tsx'])
    expect(plan.level).toBe('moderat')
    expect(plan.decisive).toEqual([{ file: 'src/ui/library/LibraryView.tsx', why: 'appkode' }])
    expect(plan.e2e.grep).toContain(specPattern('e2e/library.spec.ts'))
    expect(plan.e2e.grep).toContain(tagPattern(areaTag('bibliotek')))
  })

  it('kjører alt når én fil er risikofylt, uansett hvor mye annet som er lavt', () => {
    const plan = planChanges(['README.md', 'src/domain/layout.test.ts', 'src/ui/editor/TextToolbar.tsx', 'src/domain/schema.ts'])
    expect(plan.level).toBe('høy')
    expect(plan.decisive.map((entry) => entry.file)).toEqual(['src/domain/schema.ts'])
    expect(plan.tester.full).toBe(true)
    expect(plan.e2e).toMatchObject({ mode: 'full', visual: true, shards: [1, 2, 3, 4].slice(0, FULL_SUITE_SHARDS) })
  })

  it('kjører alt når den ikke finner noen endrede filer', () => {
    expect(planChanges([]).level).toBe('høy')
  })

  it('kjører ikke slettede tester, men typesjekker at ingen bruker dem', () => {
    const plan = planChanges(['src/domain/gammel.test.ts'], { deleted: ['src/domain/gammel.test.ts'] })
    expect(plan.tester).toMatchObject({ runUnit: false, runLint: false, typecheck: true })
  })
})

describe('utvalget av nettlesertester', () => {
  it('treffer en tagg, men ikke en lengre tagg med samme begynnelse', () => {
    const core = new RegExp(tagPattern(CORE_TAG))
    expect(core.test('[chromium] › a.spec.ts › x @pr')).toBe(true)
    expect(core.test('[chromium] › a.spec.ts › x @pr @omr-tema')).toBe(true)
    expect(core.test('[chromium] › a.spec.ts › x @presentasjon')).toBe(false)
    expect(core.test('[chromium] › a.spec.ts › x @pr-ekstra')).toBe(false)
  })

  it('treffer en spesifikasjonsfil i tittelen, men ikke en annen fil med samme ende', () => {
    const zones = new RegExp(specPattern('e2e/zones.spec.ts'))
    expect(zones.test('chromium zones.spec.ts zone editing splits')).toBe(true)
    expect(zones.test('chromium split-zones.spec.ts x')).toBe(false)
  })

  it('har én tagg per område', () => {
    expect(AREAS.map(areaTag)).toEqual(AREAS.map((area) => `@omr-${area}`))
  })

  it('deler et stort utvalg på flere runnere, men aldri flere enn hele suiten', () => {
    expect(planChanges(['src/ui/library/LibraryView.tsx']).e2e.shards.length).toBeLessThanOrEqual(2)
    const wide = planChanges([
      'src/ui/editor/theme/ThemeWorkspace.tsx',
      'src/ui/present/PresentView.tsx',
      'src/ui/library/LibraryView.tsx',
      'src/ui/video/VideoSurface.tsx',
      'src/ui/editor/compact/CompactTopBar.tsx',
      'src/ui/export/serverPdf.ts',
    ])
    expect(wide.e2e.shards.length).toBe(FULL_SUITE_SHARDS)
  })
})

describe('trustedMarker', () => {
  it('godtar en markør fra en kjøring i dette repoet', () => {
    expect(trustedMarker([marker()], REPO_ID)).not.toBeNull()
  })

  it('godtar ikke en markør fra en fork eller et annet repo', () => {
    const fork = marker({ workflow_run: { id: 7, repository_id: REPO_ID, head_repository_id: 99 } })
    const other = marker({ workflow_run: { id: 7, repository_id: 99, head_repository_id: 99 } })
    expect(trustedMarker([fork, other], REPO_ID)).toBeNull()
  })

  it('godtar ikke en utløpt markør eller en uten kjøring', () => {
    expect(trustedMarker([marker({ expired: true }), marker({ workflow_run: null })], REPO_ID)).toBeNull()
  })
})

describe('decide', () => {
  const moderate = planChanges(['src/ui/library/LibraryView.tsx'])
  const limited = planChanges(['src/domain/layout.test.ts'])

  it('hopper over et push som allerede er fullstendig testet i en PR', () => {
    const plan = decide({ workflow: 'tester', event: 'push', changes: moderate, testedMarker: marker() })
    expect(plan.tester.install).toBe(false)
    expect(plan.reasons.join(' ')).toContain('fullstendig')
  })

  it('følger endringen på et push uten markør, og kjører alt når den ikke kan avgrenses', () => {
    expect(decide({ workflow: 'tester', event: 'push', changes: limited })).toBe(limited)
    expect(decide({ workflow: 'tester', event: 'push', changes: null }).tester.full).toBe(true)
  })

  it('merker bare en fullstendig kjøring som testet', () => {
    expect(decide({ workflow: 'tester', event: 'pull_request', changes: moderate }).tester.full).toBe(true)
    expect(decide({ workflow: 'tester', event: 'pull_request', changes: limited }).tester.full).toBe(false)
  })

  it('hopper over en natt der hele suiten allerede har bestått på commiten', () => {
    const plan = decide({ workflow: 'nettlesertester', event: 'schedule', changes: null, passedNightly: NIGHT })
    expect(plan.e2e.mode).toBe('none')
    expect(plan.reasons.join(' ')).toContain(NIGHT.html_url)
  })

  it('kjører hele suiten en natt uten en bestått kjøring av samme commit', () => {
    expect(decide({ workflow: 'nettlesertester', event: 'schedule', changes: null }).e2e.mode).toBe('full')
  })

  it('kjører det som er valgt for hånd', () => {
    const run = (suite: string) => decide({ workflow: 'nettlesertester', event: 'workflow_dispatch', suite, changes: null }).e2e
    expect(run('full').mode).toBe('full')
    expect(run('pr')).toMatchObject({ mode: 'selection', grep: tagPattern(CORE_TAG), visual: false })
    expect(run('referansebilder')).toMatchObject({ mode: 'update', update: true, visual: true, shards: [1] })
  })
})

describe('summary', () => {
  it('sier nivået, filen som avgjorde det, og at en begrenset kontroll ikke er fullstendig', () => {
    const text = summary('tester', planChanges(['src/domain/layout.test.ts']))
    expect(text).toContain('Risikonivå: lav')
    expect(text).toContain('`src/domain/layout.test.ts`')
    expect(text).toContain('begrenset kontroll')
  })

  it('sier hva som ikke kjøres i nettleseren, og hvor det kjøres', () => {
    const text = summary('nettlesertester', planChanges(['src/ui/library/LibraryView.tsx']))
    expect(text).toContain('Risikonivå: moderat')
    expect(text).toContain('`@omr-bibliotek`')
    expect(text).toContain('hver natt')
  })

  it('sier hvorfor ingen nettlesertester trengs for dokumentasjon', () => {
    expect(summary('nettlesertester', planChanges(['README.md']))).toContain('dokumentasjon uten driftseffekt')
  })
})

describe('commandFor', () => {
  it('gir filnavnene som stier, så de aldri leses som valg', () => {
    const plan = planChanges(['src/-rart.test.ts'])
    expect(commandFor('enhetstester', plan)).toEqual(['npx', 'vitest', 'run', './src/-rart.test.ts'])
    expect(commandFor('lint', plan)).toEqual(['npx', 'eslint', './src/-rart.test.ts'])
  })

  it('kjører alt når planen sier det', () => {
    const plan = planChanges(['src/domain/schema.ts'])
    expect(commandFor('enhetstester', plan)).toEqual(['npx', 'vitest', 'run'])
    expect(commandFor('lint', plan)).toEqual(['npx', 'eslint', '.'])
    expect(commandFor('nettlesertester', plan, { SHARD: '2' })).toEqual([
      'npx',
      'playwright',
      'test',
      `--shard=2/${FULL_SUITE_SHARDS}`,
      '--pass-with-no-tests',
    ])
  })

  it('kjører et utvalg med ett grep-uttrykk', () => {
    const plan: Plan = planChanges(['src/ui/library/LibraryView.tsx'])
    const command = commandFor('nettlesertester', plan, { SHARD: '1' })
    expect(command.slice(0, 5)).toEqual(['npx', 'playwright', 'test', '--grep', plan.e2e.grep])
  })
})

describe('oppslagene i dette repoet', () => {
  it('finner enhetstestene som leser dokumentasjon, også gjennom en konstant med stien', () => {
    const { readers } = lookUpRepo(['docs/E2E_CI.md', 'docs/AGENT_PRESENTATION_DESIGN.md', 'src/styles/editor.css'])
    expect(readers!['docs/E2E_CI.md']).toContain('scripts/e2eCi.test.ts')
    expect(readers!['docs/AGENT_PRESENTATION_DESIGN.md']).toContain('src/server/mcp/instructions.test.ts')
    expect(readers!['src/styles/editor.css']).toContain('scripts/stylesheets.test.ts')
  })

  it('finner at ingen kode i appen importerer dokumentasjon, selv om en test har en slik import som tekst', () => {
    expect(lookUpRepo(['README.md']).docsImported).toBe(false)
  })

  it('finner enhetstestene som importerer en hjelpefil, også gjennom en annen hjelpefil', () => {
    const { readers } = lookUpRepo(['e2e/keyframesDeck.ts', 'e2e/deckParts.ts'])
    // `deckParts.ts` importeres av testpresentasjonene, og aldri av enhetstestene selv.
    for (const file of ['e2e/keyframesDeck.ts', 'e2e/deckParts.ts']) {
      expect(readers![file], file).toEqual(
        expect.arrayContaining(['src/domain/keyframes/warnings.test.ts', 'src/domain/keyframesTestDeck.test.ts']),
      )
    }
  })

  it('finner spesifikasjonene som bruker en hjelpefil, og de visuelle spesifikasjonene', () => {
    const { specUsers, visualSpecs } = lookUpRepo(['e2e/stepsPlayer.ts'])
    expect(specUsers!['e2e/stepsPlayer.ts']).toContain('e2e/presentation-steps.spec.ts')
    expect(visualSpecs).toEqual(expect.arrayContaining(['e2e/visual.spec.ts', 'e2e/visual-chrome.spec.ts']))
  })
})

/**
 * Hele skriptet mot et ekte Git-repo, slik en PR-kjøring ser det: HEAD er en
 * flettecommit, og forelderen er `main`.
 */
describe('skriptet på en PR', () => {
  let repo = ''

  afterEach(() => {
    if (repo) rmSync(repo, { recursive: true, force: true })
    repo = ''
  })

  function git(...args: string[]) {
    execFileSync('git', args, {
      cwd: repo,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Slaids',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Slaids',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
    })
  }

  function write(path: string, content: string) {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), content)
  }

  /** Lager `main` med `base`, og en PR som endrer `change` og omdøper filene i `renames`. */
  function pr(base: Record<string, string>, change: Record<string, string>, renames: Record<string, string> = {}) {
    repo = mkdtempSync(join(tmpdir(), 'slaids-ci-plan-'))
    git('init', '-q', '-b', 'main')
    for (const [path, content] of Object.entries(base)) write(path, content)
    git('add', '-A')
    git('commit', '-q', '-m', 'main')
    git('checkout', '-q', '-b', 'pr')
    for (const [path, content] of Object.entries(change)) write(path, content)
    for (const [from, to] of Object.entries(renames)) git('mv', from, to)
    git('add', '-A')
    git('commit', '-q', '-m', 'pr')
    git('checkout', '-q', 'main')
    git('merge', '-q', '--no-ff', '-m', 'flett', 'pr')
  }

  /** Planen skriptet skriver for nettlesertestene. */
  function e2eMode(): string {
    const output = join(repo, '.output')
    execFileSync('node', [SCRIPT, 'nettlesertester'], {
      cwd: repo,
      env: { ...process.env, GITHUB_EVENT_NAME: 'pull_request', GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: '' },
    })
    const plan = JSON.parse(/^plan=(.*)$/m.exec(readFileSync(output, 'utf8'))![1]) as Plan
    return plan.e2e.mode
  }

  /** Utgangskoden til `driftseffekt` for flettecommiten. */
  function runtimeEffectExit(): number | null {
    return spawnSync('node', [SCRIPT, 'driftseffekt', 'HEAD^1', 'HEAD'], { cwd: repo }).status
  }

  const BASE = { 'README.md': '# Slaids\n', 'src/ui/library/LibraryView.tsx': 'export const app = 1\n' }

  it('hopper over nettlesertestene og bygget når bare Markdown er endret', () => {
    pr(BASE, { 'README.md': '# Slaids, endret\n' })
    expect(e2eMode()).toBe('none')
    expect(runtimeEffectExit()).toBe(0)
  })

  it('lar seg ikke lure av en Markdown-import som står som tekst i en test', () => {
    const base = { ...BASE, 'scripts/x.test.ts': `const eksempel = "import doc from '../docs/hjelp.md?raw'"\n` }
    pr(base, { 'docs/hjelp.md': 'Ny hjelp\n' })
    expect(e2eMode()).toBe('none')
  })

  it('kjører når kode er endret', () => {
    pr(BASE, { 'README.md': '# Ny\n', 'src/ui/library/LibraryView.tsx': 'export const app = 2\n' })
    expect(e2eMode()).toBe('selection')
    expect(runtimeEffectExit()).toBe(1)
  })

  it('kjører når en kodefil omdøpes til Markdown', () => {
    pr(BASE, {}, { 'src/ui/library/LibraryView.tsx': 'src/ui/library/LibraryView.md' })
    expect(e2eMode()).not.toBe('none')
    expect(runtimeEffectExit()).toBe(1)
  })

  it('kjører når kode i appen importerer Markdown, også bare for å lese den som tekst', () => {
    const base = { ...BASE, 'src/help.ts': "import doc from '../docs/hjelp.md?raw'\nexport default doc\n" }
    pr(base, { 'docs/hjelp.md': 'Ny hjelp\n' })
    expect(e2eMode()).not.toBe('none')
    expect(runtimeEffectExit()).toBe(1)
  })

  it('bygger når driftseffekten ikke kan avgjøres', () => {
    pr(BASE, { 'README.md': '# Ny\n' })
    expect(spawnSync('node', [SCRIPT, 'driftseffekt', 'finnes-ikke', 'HEAD'], { cwd: repo }).status).toBe(1)
  })
})

/**
 * Den påkrevde sjekken «E2E (pr)» må alltid gi et svar. Grenbeskyttelsen
 * regner en hoppet jobb som bestått, så samlejobben må kjøre også når en del
 * er avbrutt eller feilet, og da selv bli rød.
 */
describe('samlejobben i nettlesertestene', () => {
  const workflow = readFileSync(join(process.cwd(), '.github', 'workflows', 'e2e.yml'), 'utf8')
  const job = /\n {2}e2e:\n([\s\S]*?)(?=\n {2}\S|$)/.exec(workflow)?.[1] ?? ''

  it('heter det samme som den påkrevde sjekken, venter på planen og alle delene, og kjører alltid', () => {
    expect(job).toContain("name: E2E (${{ github.event_name == 'pull_request' && 'pr'")
    expect(job).toMatch(/^ {4}needs: \[plan, kjor\]$/m)
    expect(job).toMatch(/^ {4}if: \$\{\{ always\(\) \}\}$/m)
  })

  it('blir rød når planen eller en del av kjøringen ikke besto', () => {
    expect(job).toContain('if [ "$PLAN" != success ]')
    expect(job).toContain('if [ "$KJOR" != success ]')
    expect(job.match(/exit 1/g)?.length).toBe(2)
  })
})

describe('shardTestList', () => {
  /** En rapport med to prosjekter og to filer, i den rekkefølgen Playwright lister dem. */
  const report = {
    suites: [
      {
        title: 'a.spec.ts',
        specs: [
          { title: 'én', file: 'a.spec.ts', tests: [{ projectName: 'chromium' }] },
          { title: 'to', file: 'a.spec.ts', tests: [{ projectName: 'chromium' }] },
        ],
        suites: [
          {
            title: 'gruppe',
            specs: [{ title: 'tre', file: 'a.spec.ts', tests: [{ projectName: 'chromium' }] }],
          },
        ],
      },
      {
        title: 'b.spec.ts',
        specs: [{ title: 'fire', file: 'b.spec.ts', tests: [{ projectName: 'phone-portrait' }, { projectName: 'phone-landscape' }] }],
      },
    ],
  }

  it('deler testene ut på omgang, så hver test kjøres av nøyaktig én runner', () => {
    const shards = [1, 2].map((shard) => shardTestList(report, shard, 2)!)
    expect(shards[0]).toEqual(['[chromium] › a.spec.ts › én', '[chromium] › a.spec.ts › gruppe › tre', '[phone-landscape] › b.spec.ts › fire'])
    expect(shards[1]).toEqual(['[chromium] › a.spec.ts › to', '[phone-portrait] › b.spec.ts › fire'])
  })

  /** En fil med disse testene (tittel) og describe-blokkene (tittel og testene i den). */
  const file = (specs: string[], groups: Array<[string, string[]]> = []) => ({
    suites: [
      {
        title: 'a.spec.ts',
        specs: specs.map((title) => ({ title, file: 'a.spec.ts', tests: [{ projectName: 'chromium' }] })),
        suites: groups.map(([title, inner]) => ({
          title,
          specs: inner.map((spec) => ({ title: spec, file: 'a.spec.ts', tests: [{ projectName: 'chromium' }] })),
        })),
      },
    ],
  })

  it('tar ikke med en anonym describe-blokk i linja, slik Playwright heller ikke gjør', () => {
    expect(shardTestList(file(['én'], [['', ['to']]]), 1, 1)).toEqual(['[chromium] › a.spec.ts › én', '[chromium] › a.spec.ts › to'])
  })

  it.each([
    ['tegnet Playwright deler på', 'a > b'],
    ['det andre skilletegnet', 'a › b'],
    ['mellomrom først', ' a'],
    ['mellomrom sist', 'a '],
    ['linjeskift', 'a\nb'],
  ])('gir opp når en tittel har %s', (_, title) => {
    expect(shardTestList(file([title]), 1, 2)).toBeNull()
    expect(shardTestList(file([], [[title, ['x']]]), 1, 2)).toBeNull()
  })

  it('gir opp når en linje ville truffet mer enn én test', () => {
    // test('x') og test.describe('x'): linja for testen treffer også testene i blokken.
    expect(shardTestList(file(['x'], [['x', ['y']]]), 1, 2)).toBeNull()
    // To anonyme blokker med samme testtittel gir to like linjer.
    expect(shardTestList(file([], [['', ['x']], ['', ['x']]]), 1, 2)).toBeNull()
    // En test uten tittel ville truffet hele blokken den står i.
    expect(shardTestList(file([], [['gruppe', ['', 'x']]]), 1, 2)).toBeNull()
  })

  it('bruker testlista i stedet for --shard når den finnes', () => {
    const plan = planChanges(['src/domain/schema.ts'])
    expect(commandFor('nettlesertester', plan, { SHARD: '2', TEST_LIST: '/tmp/liste.txt' })).toEqual([
      'npx',
      'playwright',
      'test',
      '--test-list',
      '/tmp/liste.txt',
      '--pass-with-no-tests',
    ])
  })
})
