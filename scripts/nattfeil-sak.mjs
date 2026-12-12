#!/usr/bin/env node
/**
 * Holder én GitHub-sak i takt med den nattlige kjøringen av «Nettlesertester».
 *
 * - **Rød natt:** finnes det ingen åpen sak med merket `nattfeil`, opprettes
 *   den; ellers får den en kommentar. Begge sier hvilken commit og kjøring det
 *   gjaldt og hvilke tester som feilet, så den som følger opp, slipper å lete i
 *   loggen.
 * - **Grønn natt:** en åpen sak får en siste kommentar og lukkes.
 * - Alt annet (avbrutt, hoppet over, en kjøring som ikke er nattlig) endrer
 *   ingenting.
 *
 * Saken er signalet koordinatoren følger opp (rutinen står i saksteksten,
 * `issueBody` under). Den skal ikke lukkes for hånd for å få ro: den lukkes av
 * første grønne natt.
 *
 * Kalles av `.github/workflows/nattfeil.yml`. Kan prøves for hånd uten å endre
 * noe, mot en ekte kjøring:
 *
 *   TORRKJORING=1 RUN_ID=<id> GITHUB_REPOSITORY=peohol/slaids \
 *     GITHUB_TOKEN=$(gh auth token) node scripts/nattfeil-sak.mjs
 *
 * Ingen avhengigheter, med vilje: jobben trenger verken `npm ci` eller bygg.
 */

import { pathToFileURL } from 'node:url'

/** Merket som skiller saken fra alle andre. Én åpen sak med det om gangen. */
export const LABEL = 'nattfeil'
export const ISSUE_TITLE = 'Nattkjøringen av nettlesertestene er rød'

/** Så mange feilede tester listes; resten står i kjøringen. */
const MAX_TESTS = 25

const RED = new Set(['failure', 'timed_out', 'startup_failure'])

/** `rød`, `grønn` eller `null` (ingen endring) for en avsluttet kjøring. */
export function verdict(run) {
  if (run.event !== 'schedule') return null
  if (run.conclusion === 'success') return 'grønn'
  if (RED.has(run.conclusion)) return 'rød'
  return null
}

/**
 * Testene Playwright merket som feilet (`✘`), slik de står i jobbloggen, uten
 * tidsstempel, løpenummer og varighet. Hver test én gang, i loggens rekkefølge.
 */
export function failedTests(log) {
  const tests = []
  for (const line of log.split('\n')) {
    const match = /✘\s+\d+\s+(\[[^\]]+\] › .*?)(?:\s+\([\d.]+(?:ms|s|m|h)\))?\s*$/.exec(line)
    if (match && !tests.includes(match[1])) tests.push(match[1])
  }
  return tests
}

/** Usynlig merke i en kommentar, så samme kjøring (og forsøk) aldri meldes to ganger. */
export function runMarker(run) {
  return `<!-- nattkjøring:${run.id}:${run.run_attempt ?? 1} -->`
}

function when(run) {
  const started = new Date(run.run_started_at ?? run.created_at)
  return started.toLocaleString('nb-NO', { timeZone: 'Europe/Oslo', dateStyle: 'short', timeStyle: 'short' })
}

function runLine(run) {
  return `Commit \`${run.head_sha.slice(0, 7)}\` på \`main\`, startet ${when(run)} norsk tid. [Kjøringen](${run.html_url}).`
}

/** Kommentaren (og første avsnitt i saken) for en rød natt. */
export function redEntry(run, tests) {
  const shown = tests.slice(0, MAX_TESTS).map((test) => `- \`${test.replaceAll('`', "'")}\``)
  const more = tests.length > MAX_TESTS ? [`- … og ${tests.length - MAX_TESTS} til, se kjøringen.`] : []
  const list = tests.length
    ? ['Feilet:', '', ...shown, ...more]
    : ['Fant ingen feilet test i loggen. Feilen ligger trolig før testene (installasjon, bygg, tidsavbrudd); se kjøringen.']
  return [runMarker(run), `### Rød natt`, '', runLine(run), '', ...list].join('\n')
}

/** Teksten i en ny sak: rutinen først, så den første røde natten. */
export function issueBody(run, tests) {
  return [
    'Den nattlige kjøringen av hele nettlesertestsuiten (`Nettlesertester`, `e2e.yml`) feilet. ' +
      'Saken opprettes og oppdateres av `.github/workflows/nattfeil.yml`, og lukkes av seg selv av første grønne natt.',
    '',
    '**Rutine:** Koordinatoren i Slaids-prosjektet ser etter åpne saker med merket `nattfeil` og gir saken til en arbeidstråd. ' +
      'Arbeidstråden avklarer først om feilen er en designregresjon, en tilsiktet endring med foreldet referansebilde, ' +
      'eller en ustabil test (diffbildene ligger i artefaktene `playwright-rapport-full…` i kjøringen), og retter årsaken i en egen PR. ' +
      'Et referansebilde oppdateres bare når endringen er tilsiktet, og bildet er sett over. Ingen test hoppes over eller prøves på nytt for å bli grønn.',
    '',
    redEntry(run, tests),
  ].join('\n')
}

export function greenComment(run) {
  return [runMarker(run), '### Grønn natt', '', `${runLine(run)} Hele suiten besto, så saken lukkes.`].join('\n')
}

/**
 * Hva som skal gjøres: `opprett`, `kommenter`, `lukk` eller `ingenting`.
 * `alreadyReported`: saken har allerede en kommentar for denne kjøringen.
 */
export function plan({ verdict: result, openIssue, alreadyReported }) {
  if (result === 'rød') {
    if (!openIssue) return 'opprett'
    return alreadyReported ? 'ingenting' : 'kommenter'
  }
  if (result === 'grønn' && openIssue && !alreadyReported) return 'lukk'
  return 'ingenting'
}

function client(env) {
  const base = `${env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${env.GITHUB_REPOSITORY}`
  return async function github(path, { method = 'GET', body, text = false } = {}) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${env.GITHUB_TOKEN}`,
        'x-github-api-version': '2022-11-28',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (method === 'GET' && response.status === 404) return null
    if (!response.ok) throw new Error(`GitHub svarte ${response.status} på ${method} ${path}`)
    return text ? response.text() : response.json()
  }
}

async function collectFailedTests(github, run) {
  const { jobs } = await github(`/actions/runs/${run.id}/jobs?per_page=100`)
  const tests = []
  for (const job of jobs.filter((candidate) => RED.has(candidate.conclusion))) {
    const log = await github(`/actions/jobs/${job.id}/logs`, { text: true })
    for (const test of failedTests(log ?? '')) if (!tests.includes(test)) tests.push(test)
  }
  return tests
}

async function main() {
  const env = process.env
  for (const name of ['RUN_ID', 'GITHUB_REPOSITORY', 'GITHUB_TOKEN']) {
    if (!env[name]) throw new Error(`Mangler ${name}.`)
  }
  const dryRun = Boolean(env.TORRKJORING)
  const github = client(env)

  const run = await github(`/actions/runs/${env.RUN_ID}`)
  if (!run) throw new Error(`Fant ikke kjøringen ${env.RUN_ID}.`)
  const result = verdict(run)

  const [openIssue] = await github(`/issues?labels=${LABEL}&state=open&per_page=1`)
  // Merket kan stå i selve saken (natten som opprettet den) eller i en kommentar.
  let alreadyReported = false
  if (openIssue && result) {
    const texts = [openIssue.body ?? '']
    for (let page = 1; ; page += 1) {
      const comments = await github(`/issues/${openIssue.number}/comments?per_page=100&page=${page}`)
      texts.push(...comments.map((comment) => comment.body ?? ''))
      if (comments.length < 100) break
    }
    alreadyReported = texts.some((text) => text.includes(runMarker(run)))
  }

  const action = plan({ verdict: result, openIssue, alreadyReported })
  console.log(`Kjøring ${run.id} (${run.event}, ${run.conclusion}): ${result ?? 'ingen endring'} → ${action}.`)
  if (action === 'ingenting') return

  const tests = result === 'rød' ? await collectFailedTests(github, run) : []
  if (dryRun) {
    const text = action === 'lukk' ? greenComment(run) : action === 'opprett' ? issueBody(run, tests) : redEntry(run, tests)
    console.log(`Tørrkjøring, ingenting endret. Ville skrevet:\n\n${text}`)
    return
  }

  if (action === 'opprett') {
    if (!(await github(`/labels/${LABEL}`))) {
      await github('/labels', {
        method: 'POST',
        body: { name: LABEL, color: 'b60205', description: 'Den nattlige nettlesertestkjøringen er rød' },
      })
    }
    const issue = await github('/issues', {
      method: 'POST',
      body: { title: ISSUE_TITLE, body: issueBody(run, tests), labels: [LABEL] },
    })
    console.log(`Opprettet sak #${issue.number}.`)
  } else if (action === 'kommenter') {
    await github(`/issues/${openIssue.number}/comments`, { method: 'POST', body: { body: redEntry(run, tests) } })
    console.log(`Kommenterte sak #${openIssue.number}.`)
  } else {
    await github(`/issues/${openIssue.number}/comments`, { method: 'POST', body: { body: greenComment(run) } })
    await github(`/issues/${openIssue.number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } })
    console.log(`Lukket sak #${openIssue.number}.`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main()
}
