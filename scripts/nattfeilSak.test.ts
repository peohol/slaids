// @vitest-environment node
/**
 * `scripts/nattfeil-sak.mjs`: én GitHub-sak som følger den nattlige
 * nettlesertestkjøringen. En rød natt skal alltid gi et synlig spor (ny sak
 * eller kommentar), en grønn natt skal lukke saken, og ingenting annet skal
 * røre den.
 *
 * Skriptet kjøres også ende til ende mot en falsk GitHub, slik det kjører i
 * `.github/workflows/nattfeil.yml`.
 */

import { spawn } from 'node:child_process'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ISSUE_TITLE,
  LABEL,
  failedTests,
  greenComment,
  issueBody,
  plan,
  redEntry,
  runMarker,
  verdict,
  type NightRun,
} from './nattfeil-sak.mjs'

const SCRIPT = join(process.cwd(), 'scripts', 'nattfeil-sak.mjs')

function run(overrides: Partial<NightRun> = {}): NightRun {
  return {
    id: 101,
    event: 'schedule',
    conclusion: 'failure',
    head_sha: 'a02360a1234567890abcdef1234567890abcdef0',
    html_url: 'https://github.com/eier/repo/actions/runs/101',
    run_attempt: 1,
    run_started_at: '2026-12-11T18:04:27Z',
    created_at: '2026-12-11T18:04:27Z',
    ...overrides,
  }
}

/** Et utdrag av en ekte jobblogg fra en rød natt. */
const LOG = [
  '2026-12-11T18:11:11.5920131Z   -  159 [chromium] › e2e/gradient-editor.spec.ts:500:3 › gradienteditoren › skjermbilder',
  '2026-12-11T18:22:20.0000000Z   ✓  459 [chromium] › e2e/visual-chrome.spec.ts:161:5 › app-chromen › færre soner (6.1s)',
  '2026-12-11T18:22:28.6290602Z   ✘  460 [chromium] › e2e/visual-chrome.spec.ts:176:5 › app-chromen, visuelt › soneredigering › inspektøren (4.3s)',
  '2026-12-11T18:22:28.6334877Z ##[error]  1) [chromium] › e2e/visual-chrome.spec.ts:176:5 › app-chromen, visuelt › soneredigering › inspektøren ',
  '2026-12-04T03:18:12.2047442Z   ✘  219 [phone-portrait] › e2e/pill-effects.spec.ts:162:3 › pillene › skriving (1.0m)',
  '2026-12-04T03:18:12.2047442Z   ✘  219 [phone-portrait] › e2e/pill-effects.spec.ts:162:3 › pillene › skriving (1.0m)',
  '2026-12-11T18:30:03.2575898Z   1 failed',
].join('\n')

describe('verdict', () => {
  it('bare nattlige kjøringer teller, og bare et klart utfall endrer noe', () => {
    expect(verdict(run({ conclusion: 'success' }))).toBe('grønn')
    for (const conclusion of ['failure', 'timed_out', 'startup_failure']) {
      expect(verdict(run({ conclusion }))).toBe('rød')
    }
    for (const conclusion of ['cancelled', 'skipped', 'neutral', 'action_required', null]) {
      expect(verdict(run({ conclusion }))).toBeNull()
    }
    for (const event of ['pull_request', 'workflow_dispatch', 'push']) {
      expect(verdict(run({ event, conclusion: 'failure' }))).toBeNull()
      expect(verdict(run({ event, conclusion: 'success' }))).toBeNull()
    }
  })
})

describe('failedTests', () => {
  it('tar bare de feilede testene, uten tidsstempel, nummer og varighet, hver én gang', () => {
    expect(failedTests(LOG)).toEqual([
      '[chromium] › e2e/visual-chrome.spec.ts:176:5 › app-chromen, visuelt › soneredigering › inspektøren',
      '[phone-portrait] › e2e/pill-effects.spec.ts:162:3 › pillene › skriving',
    ])
  })

  it('en logg uten feilede tester gir en tom liste', () => {
    expect(failedTests('npm ERR! bygget feilet\n')).toEqual([])
  })
})

describe('plan', () => {
  const issue = { number: 7 }
  it('rød natt: ny sak når ingen er åpen, ellers en kommentar, aldri to ganger for samme kjøring', () => {
    expect(plan({ verdict: 'rød', openIssue: undefined, alreadyReported: false })).toBe('opprett')
    expect(plan({ verdict: 'rød', openIssue: issue, alreadyReported: false })).toBe('kommenter')
    expect(plan({ verdict: 'rød', openIssue: issue, alreadyReported: true })).toBe('ingenting')
  })

  it('grønn natt lukker en åpen sak, og gjør ingenting uten en', () => {
    expect(plan({ verdict: 'grønn', openIssue: issue, alreadyReported: false })).toBe('lukk')
    expect(plan({ verdict: 'grønn', openIssue: undefined, alreadyReported: false })).toBe('ingenting')
  })

  it('uten et klart utfall røres ingenting', () => {
    expect(plan({ verdict: null, openIssue: issue, alreadyReported: false })).toBe('ingenting')
    expect(plan({ verdict: null, openIssue: undefined, alreadyReported: false })).toBe('ingenting')
  })
})

describe('tekstene', () => {
  it('en rød natt nevner commit, norsk tid, kjøringen og hver feilet test', () => {
    const text = redEntry(run(), ['[chromium] › e2e/a.spec.ts:1:1 › en `test`'])
    expect(text).toContain(runMarker(run()))
    expect(text).toContain('`a02360a`')
    expect(text).toContain('19:04')
    expect(text).toContain('(https://github.com/eier/repo/actions/runs/101)')
    expect(text).toContain("- `[chromium] › e2e/a.spec.ts:1:1 › en 'test'`")
  })

  it('en rød natt uten testliste sier at feilen ligger før testene', () => {
    expect(redEntry(run(), [])).toMatch(/Fant ingen feilet test/)
  })

  it('en lang liste kortes av og sier hvor mange som mangler', () => {
    const tests = Array.from({ length: 30 }, (_, index) => `[chromium] › e2e/t.spec.ts:${index}:1 › t`)
    const text = redEntry(run(), tests)
    expect(text).toContain('e2e/t.spec.ts:24:1')
    expect(text).not.toContain('e2e/t.spec.ts:25:1')
    expect(text).toContain('og 5 til')
  })

  it('saken forklarer rutinen og at referansebilder ikke oppdateres ukritisk', () => {
    const body = issueBody(run(), [])
    expect(body).toContain(`\`${LABEL}\``)
    expect(body).toMatch(/Koordinatoren/)
    expect(body).toMatch(/referansebilde oppdateres bare når endringen er tilsiktet/)
    expect(body).toContain(runMarker(run()))
  })

  it('merket skiller forsøkene på samme kjøring', () => {
    expect(runMarker(run({ run_attempt: 2 }))).not.toBe(runMarker(run()))
    expect(greenComment(run())).toContain(runMarker(run()))
  })
})

/*
 * Ende til ende: skriptet mot en falsk GitHub som husker hvilke kall det fikk.
 */
interface Call {
  method: string
  path: string
  body?: Record<string, unknown>
}

interface World {
  run: NightRun
  openIssues?: { number: number; body?: string }[]
  comments?: { body: string }[]
  /** Kommentarene side for side; ellers er `comments` den eneste siden. */
  commentPages?: { body: string }[][]
  labelExists?: boolean
}

let server: Server | null = null

afterEach(() => {
  server?.close()
  server = null
})

async function readBody(request: IncomingMessage) {
  let raw = ''
  for await (const chunk of request) raw += chunk
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined
}

async function fakeGitHub(world: World) {
  const calls: Call[] = []
  server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const path = url.pathname.replace('/repos/eier/repo', '')
    const call: Call = { method: request.method ?? 'GET', path, body: await readBody(request) }
    calls.push(call)
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(typeof value === 'string' ? value : JSON.stringify(value))
    }
    if (call.method === 'GET' && path === `/actions/runs/${world.run.id}`) return send(200, world.run)
    if (call.method === 'GET' && path === `/actions/runs/${world.run.id}/jobs`) {
      return send(200, { jobs: [{ id: 9, conclusion: world.run.conclusion }] })
    }
    if (call.method === 'GET' && path === '/actions/jobs/9/logs') return send(200, LOG)
    if (call.method === 'GET' && path === '/issues') return send(200, world.openIssues ?? [])
    if (call.method === 'GET' && /^\/issues\/\d+\/comments$/.test(path)) {
      const pages = world.commentPages ?? [world.comments ?? []]
      return send(200, pages[Number(url.searchParams.get('page') ?? '1') - 1] ?? [])
    }
    if (call.method === 'GET' && path === `/labels/${LABEL}`) {
      return world.labelExists ? send(200, { name: LABEL }) : send(404, {})
    }
    if (call.method === 'POST' && path === '/issues') return send(201, { number: 12 })
    if (call.method === 'POST' || call.method === 'PATCH') return send(200, {})
    return send(500, { message: `uventet kall ${call.method} ${path}` })
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  const { port } = server!.address() as AddressInfo
  return { calls, url: `http://127.0.0.1:${port}` }
}

async function runScript(world: World, extraEnv: Record<string, string> = {}) {
  const { calls, url } = await fakeGitHub(world)
  const result = await new Promise<{ code: number | null; output: string }>((resolve) => {
    const child = spawn(process.execPath, [SCRIPT], {
      env: {
        PATH: process.env.PATH ?? '',
        GITHUB_API_URL: url,
        GITHUB_REPOSITORY: 'eier/repo',
        GITHUB_TOKEN: 'falsk',
        RUN_ID: String(world.run.id),
        ...extraEnv,
      },
    })
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    child.on('close', (code) => resolve({ code, output }))
  })
  const writes = calls.filter((call) => call.method !== 'GET')
  return { ...result, calls, writes }
}

describe('skriptet ende til ende', () => {
  it('første røde natt oppretter merket og saken med de feilede testene', async () => {
    const { code, writes } = await runScript({ run: run() })
    expect(code).toBe(0)
    expect(writes.map((call) => `${call.method} ${call.path}`)).toEqual(['POST /labels', 'POST /issues'])
    const issue = writes[1].body!
    expect(issue.title).toBe(ISSUE_TITLE)
    expect(issue.labels).toEqual([LABEL])
    expect(issue.body).toContain('e2e/visual-chrome.spec.ts:176:5')
  })

  it('en ny rød natt kommenterer den åpne saken, men bare én gang per kjøring', async () => {
    const first = await runScript({ run: run(), openIssues: [{ number: 7 }], labelExists: true })
    expect(first.writes.map((call) => `${call.method} ${call.path}`)).toEqual(['POST /issues/7/comments'])
    server?.close()

    const again = await runScript({
      run: run(),
      openIssues: [{ number: 7 }],
      comments: [{ body: redEntry(run(), []) }],
    })
    expect(again.code).toBe(0)
    expect(again.writes).toEqual([])
  })

  it('en ny kjøring av varslingen rett etter at saken ble opprettet, melder ikke natten på nytt', async () => {
    const { code, writes } = await runScript({
      run: run(),
      openIssues: [{ number: 7, body: issueBody(run(), []) }],
      comments: [],
    })
    expect(code).toBe(0)
    expect(writes).toEqual([])
  })

  it('merket finnes også når saken har mer enn én side med kommentarer', async () => {
    const filler = Array.from({ length: 100 }, () => ({ body: 'annen kommentar' }))
    const { writes, calls } = await runScript({
      run: run(),
      openIssues: [{ number: 7 }],
      commentPages: [filler, [{ body: redEntry(run(), []) }]],
    })
    expect(calls.filter((call) => call.path === '/issues/7/comments' && call.method === 'GET')).toHaveLength(2)
    expect(writes).toEqual([])
  })

  it('en grønn natt kommenterer og lukker den åpne saken', async () => {
    const { writes } = await runScript({ run: run({ conclusion: 'success' }), openIssues: [{ number: 7 }] })
    expect(writes.map((call) => `${call.method} ${call.path}`)).toEqual([
      'POST /issues/7/comments',
      'PATCH /issues/7',
    ])
    expect(writes[1].body).toEqual({ state: 'closed', state_reason: 'completed' })
  })

  it('en avbrutt natt eller en PR-kjøring rører ikke saken', async () => {
    for (const changed of [{ conclusion: 'cancelled' }, { event: 'pull_request' }]) {
      const { code, writes } = await runScript({ run: run(changed), openIssues: [{ number: 7 }] })
      expect(code).toBe(0)
      expect(writes).toEqual([])
      server?.close()
    }
  })

  it('en tørrkjøring leser, men skriver ingenting', async () => {
    const { code, writes, output } = await runScript({ run: run() }, { TORRKJORING: '1' })
    expect(code).toBe(0)
    expect(writes).toEqual([])
    expect(output).toContain('Tørrkjøring')
  })

  it('et kall som feiler, gir en rød jobb i stedet for en stille glipp', async () => {
    const { code } = await runScript({ run: run(), openIssues: [{ number: 7 }] }, { RUN_ID: '999' })
    expect(code).not.toBe(0)
  })
})
