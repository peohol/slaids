/**
 * `scripts/vercel-ignore-build.sh` mot ekte Git-repoer.
 *
 * Reglene (PRINSIPPER.md § 8):
 * - Forhåndsvisning bygges bare for en commit merket «[forhåndsvisning]».
 * - Produksjon bygges bare når commiten er nyere enn forrige produksjonsbygg
 *   (`VERCEL_GIT_PREVIOUS_SHA`) og noe endret siden da har driftseffekt, slik
 *   `scripts/ci-plan.mjs driftseffekt` avgjør det. Grunnlaget er alt siden
 *   forrige bygg, ikke bare siste commit.
 * - En eldre commit bygges aldri over en nyere (tip-of-branch-vakten).
 * - Vercels klone er grunn; mangler forrige produksjonsbygg, hentes mer
 *   historikk før avgjørelsen.
 */

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const ROOT = process.cwd()
const SCRIPT = join(ROOT, 'scripts', 'vercel-ignore-build.sh')
const MISSING = 'f'.repeat(40)

const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Slaids',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Slaids',
  GIT_COMMITTER_EMAIL: 'test@example.com',
}

let workspace = ''
let repo = ''

/**
 * Én linje med historikk, eldste først:
 * kode, kode, dokumentasjon, dokumentasjon, blandet (kode + dokumentasjon).
 */
const c: string[] = []

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    env: { ...process.env, ...GIT_ENV },
    encoding: 'utf8',
  }).trim()
}

function commit(message: string, files: Record<string, string>): string {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), content)
  }
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', message)
  return git(repo, 'rev-parse', 'HEAD')
}

beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), 'vercel-ignore-'))
  repo = join(workspace, 'repo')
  mkdirSync(repo)
  git(repo, 'init', '-q', '-b', 'main')
  c.push(commit('Første versjon', { 'src/app.ts': 'export const a = 1\n' }))
  c.push(commit('Kodeendring', { 'src/app.ts': 'export const a = 2\n' }))
  c.push(commit('Dokumentasjon', { 'docs/NOTAT.md': '# Notat\n' }))
  c.push(commit('Mer dokumentasjon', { 'README.md': '# Slaids\n', 'docs/NOTAT.md': '# Notat 2\n' }))
  c.push(commit('Blandet', { 'src/app.ts': 'export const a = 3\n', 'docs/NOTAT.md': '# Notat 3\n' }))
})

afterAll(() => rmSync(workspace, { recursive: true, force: true }))

/** Kjører skriptet i `cwd`: om bygget kjøres, og linjen det skrev i loggen. */
function run(env: Record<string, string>, cwd = repo): { build: boolean; log: string } {
  const head = env.VERCEL_GIT_COMMIT_SHA
  if (head && head !== MISSING) git(cwd, 'checkout', '-q', head)
  try {
    const log = execFileSync('sh', [SCRIPT], {
      cwd,
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...GIT_ENV, ...env },
      encoding: 'utf8',
      stdio: 'pipe',
    })
    return { build: false, log }
  } catch (error) {
    const { status, stdout } = error as { status: number; stdout: string }
    return { build: status === 1, log: stdout }
  }
}

/** True når bygget kjøres. */
function builds(env: Record<string, string>, cwd = repo): boolean {
  return run(env, cwd).build
}

function production(head: string, previous: string, extra: Record<string, string> = {}, cwd = repo) {
  return builds(
    { VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_SHA: head, VERCEL_GIT_PREVIOUS_SHA: previous, ...extra },
    cwd,
  )
}

describe('Vercels produksjonsbygg', () => {
  it('bygger en nyere commit når endringene siden forrige bygg har driftseffekt', () => {
    expect(production(c[1], c[0])).toBe(true)
    expect(production(c[4], c[3])).toBe(true)
  })

  it('hopper over når alt endret siden forrige bygg er uten driftseffekt', () => {
    expect(production(c[2], c[1])).toBe(false)
    expect(production(c[3], c[1])).toBe(false)
  })

  it('vurderer alt siden forrige produksjonsbygg, ikke bare siste commit', () => {
    // Siste commit er ren dokumentasjon, men en kodeendring venter siden forrige bygg.
    expect(production(c[3], c[0])).toBe(true)
    // En blandet commit etter hoppede dokumentasjonscommiter bygges.
    expect(production(c[4], c[1])).toBe(true)
  })

  it('hopper over en commit som er eldre enn forrige produksjonsbygg', () => {
    expect(production(c[1], c[4])).toBe(false)
    expect(production(c[0], c[1])).toBe(false)
  })

  it('hopper over, og sier hvorfor, når forrige produksjonsbygg mangler og historikk ikke kan hentes', () => {
    const result = run({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_SHA: c[4], VERCEL_GIT_PREVIOUS_SHA: MISSING })
    expect(result.build).toBe(false)
    expect(result.log).toContain('kunne ikke hente historikk fra GitHub')
    expect(result.log).toContain('SLAIDS_ALLOW_OLDER_BUILD=1')
  })

  it('hopper over når commiten og forrige produksjonsbygg ikke har felles historikk', () => {
    git(repo, 'checkout', '-q', '--orphan', 'omskrevet')
    const orphan = commit('Omskrevet historikk', { 'src/app.ts': 'export const a = 9\n' })
    git(repo, 'checkout', '-q', 'main')
    expect(production(orphan, c[4])).toBe(false)
    expect(production(c[4], orphan)).toBe(false)
  })

  it('bygger samme commit på nytt, og bygger første gang uten forrige bygg', () => {
    expect(production(c[3], c[3])).toBe(true)
    expect(production(c[3], '')).toBe(true)
  })

  it('kan overstyres for ett bygg', () => {
    expect(production(c[4], MISSING, { SLAIDS_ALLOW_OLDER_BUILD: '1' })).toBe(true)
    expect(production(c[3], c[2], { SLAIDS_ALLOW_OLDER_BUILD: '1' })).toBe(true)
  })
})

describe('Vercels grunne klone', () => {
  /** En grunn klone av `head` med `depth` commiter, med repoet som `origin`. */
  function shallowClone(name: string, head: string, depth: number): string {
    const clone = join(workspace, name)
    git(workspace, 'clone', '-q', '--no-tags', `--depth=${depth}`, '--branch', 'main', `file://${repo}`, clone)
    git(clone, 'checkout', '-q', head)
    return clone
  }

  beforeAll(() => {
    git(repo, 'checkout', '-q', 'main')
  })

  it('henter mer historikk når forrige produksjonsbygg ligger bak klonen, og bygger kodeendringen', () => {
    const clone = shallowClone('grunn-ny', c[4], 1)
    expect(git(clone, 'rev-list', '--count', 'HEAD')).toBe('1')
    expect(production(c[4], c[0], {}, clone)).toBe(true)
  })

  it('henter mer historikk og hopper over når bare dokumentasjon er endret', () => {
    const clone = shallowClone('grunn-dok', c[4], 1)
    git(clone, 'fetch', '-q', '--depth=1', 'origin', c[3])
    git(clone, 'checkout', '-q', c[3])
    expect(production(c[3], c[1], {}, clone)).toBe(false)
  })

  it('hopper over når hentingen feiler, og sier det i loggen', () => {
    const clone = shallowClone('grunn-uten-nett', c[4], 1)
    git(clone, 'remote', 'set-url', 'origin', `file://${join(workspace, 'finnes-ikke')}`)
    const result = run(
      { VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_SHA: c[4], VERCEL_GIT_PREVIOUS_SHA: c[0] },
      clone,
    )
    expect(result.build).toBe(false)
    expect(result.log).toContain('kunne ikke hente historikk fra GitHub')
  })

  it('henter hele historikken, også når forrige produksjonsbygg ligger over 200 commiter bak', () => {
    // Egen lang historikk: første commit legger til kode, så 210 dokumentasjonscommiter
    // (med Vercels vakt ville de vært hoppet over), og til sist en kodeendring.
    const long = join(workspace, 'lang')
    mkdirSync(long)
    git(long, 'init', '-q', '-b', 'main')
    const files = (n: number) => (n === 0 || n === 211 ? `src/app.ts` : `docs/NOTAT.md`)
    const stream = Array.from({ length: 212 }, (_, n) => {
      const content = `${files(n)} ${n}\n`
      return [
        'commit refs/heads/main',
        `mark :${n + 1}`,
        `committer Slaids <test@example.com> ${1_700_000_000 + n} +0000`,
        'data 6',
        `nr ${String(n).padStart(3, '0')}`,
        `M 100644 inline ${files(n)}`,
        `data ${Buffer.byteLength(content)}`,
        content,
      ].join('\n')
    }).join('\n')
    execFileSync('git', ['fast-import', '--quiet'], { cwd: long, input: stream })
    const first = git(long, 'rev-list', '--max-parents=0', 'main')
    const tip = git(long, 'rev-parse', 'main')
    expect(git(long, 'rev-list', '--count', 'main')).toBe('212')

    const clone = join(workspace, 'lang-grunn')
    git(workspace, 'clone', '-q', '--no-tags', '--depth=1', `file://${long}`, clone)
    expect(production(tip, first, {}, clone)).toBe(true)
  })

  it('hopper over når forrige produksjonsbygg ligger på en sidelinje, og sier hvorfor', () => {
    git(repo, 'checkout', '-q', '-b', 'sidelinje', c[2])
    const side = commit('Sidelinje', { 'src/side.ts': 'export const s = 1\n' })
    git(repo, 'checkout', '-q', 'main')
    const clone = shallowClone('grunn-sidelinje', c[4], 1)
    const result = run({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_SHA: c[4], VERCEL_GIT_PREVIOUS_SHA: side }, clone)
    expect(result.build).toBe(false)
    expect(result.log).toContain('er forfar til den andre')
    expect(result.log).toContain('SLAIDS_ALLOW_OLDER_BUILD=1')
  })

  it('hopper over når forrige produksjonsbygg ikke finnes noe sted, og sier at hentingen virket', () => {
    const clone = shallowClone('grunn-mangler', c[4], 1)
    const result = run({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_SHA: c[4], VERCEL_GIT_PREVIOUS_SHA: MISSING }, clone)
    expect(result.build).toBe(false)
    expect(result.log).toContain('heller ikke på GitHub')
  })

  it('hopper over en sen, eldre commit selv når klonen er grunn', () => {
    const clone = shallowClone('grunn-eldre', c[4], 1)
    git(clone, 'fetch', '-q', '--depth=1', 'origin', c[1])
    git(clone, 'checkout', '-q', c[1])
    expect(production(c[1], c[4], {}, clone)).toBe(false)
  })
})

describe('Vercels forhåndsvisninger', () => {
  function preview(message: string): boolean {
    git(repo, 'checkout', '-q', c[4])
    git(repo, 'commit', '-q', '--allow-empty', '-m', message)
    const head = git(repo, 'rev-parse', 'HEAD')
    git(repo, 'checkout', '-q', c[4])
    return builds({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_SHA: head, VERCEL_GIT_PREVIOUS_SHA: c[0] })
  }

  it('bygges bare for en commit merket [forhåndsvisning]', () => {
    expect(preview('Ny knapp i verktøylinjen')).toBe(false)
    expect(preview('Ny knapp i verktøylinjen [forhåndsvisning]')).toBe(true)
    expect(preview('Ny knapp\n\nKlar til vurdering. [Forhåndsvisning]')).toBe(true)
  })

  it('bygger alltid andre miljøer enn produksjon og forhåndsvisning', () => {
    expect(builds({ VERCEL_ENV: 'development', VERCEL_GIT_COMMIT_SHA: c[0], VERCEL_GIT_PREVIOUS_SHA: c[4] })).toBe(
      true,
    )
  })
})

it('er koblet inn som Vercels ignoreCommand', () => {
  const config = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as { ignoreCommand?: string }
  expect(config.ignoreCommand).toBe('sh scripts/vercel-ignore-build.sh')
})
