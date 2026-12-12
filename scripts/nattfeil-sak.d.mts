// Typene til de rene funksjonene i `nattfeil-sak.mjs`, for testene.

export interface NightRun {
  id: number
  event: string
  conclusion: string | null
  head_sha: string
  html_url: string
  run_attempt?: number
  run_started_at?: string
  created_at: string
}

export type Verdict = 'rød' | 'grønn' | null
export type Action = 'opprett' | 'kommenter' | 'lukk' | 'ingenting'

export const LABEL: string
export const ISSUE_TITLE: string
export function verdict(run: Pick<NightRun, 'event' | 'conclusion'>): Verdict
export function failedTests(log: string): string[]
export function runMarker(run: Pick<NightRun, 'id' | 'run_attempt'>): string
export function redEntry(run: NightRun, tests: string[]): string
export function issueBody(run: NightRun, tests: string[]): string
export function greenComment(run: NightRun): string
export function plan(facts: { verdict: Verdict; openIssue: unknown; alreadyReported: boolean }): Action
