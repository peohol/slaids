// Typene til de rene funksjonene i `ci-plan.mjs`, for testene og for andre skript.

export type Level = 'ingen' | 'lav' | 'moderat' | 'høy'
export type Area = 'redigering' | 'tema' | 'presentasjon' | 'deling' | 'eksport' | 'media' | 'mobil' | 'bibliotek'

export interface MarkerArtifact {
  name: string
  expired: boolean
  workflow_run?: { id: number; repository_id: number; head_repository_id: number } | null
}

export interface RunRef {
  id: number
  html_url: string
}

export interface ClassifiedFile {
  file: string
  level: Level
  kind: string
  why: string
  drift: boolean
  visual: boolean
  areas: Area[]
}

export interface TesterSteps {
  full: boolean
  install: boolean
  typecheck: boolean
  lint: 'alt' | string[]
  runLint: boolean
  unit: 'alle' | string[]
  runUnit: boolean
  build: boolean
}

export interface E2ePlan {
  mode: 'none' | 'selection' | 'full' | 'update'
  grep: string
  visual: boolean
  update: boolean
  shards: number[]
  selected: string[]
}

export interface Plan {
  level: Level | null
  decisive: { file: string; why: string }[]
  areas: Area[]
  tester: TesterSteps
  e2e: E2ePlan
  reasons: string[]
}

export interface Lookups {
  readers?: Record<string, string[]>
  specUsers?: Record<string, string[]>
  visualSpecs?: string[]
  docsImported?: boolean
  deleted?: string[]
}

export interface PlanFacts {
  workflow: 'tester' | 'nettlesertester'
  event: string
  suite?: string
  changes: Plan | null
  testedMarker?: MarkerArtifact | null
  passedNightly?: RunRef | null
}

export const LEVELS: Level[]
export const CORE_TAG: string
export const AREAS: Area[]
export const FULL_SUITE_SHARDS: number
export const RULES: { level: Level; kind: string; why: string; globs: string[]; drift: boolean }[]
export const AREA_RULES: { areas: Area[]; globs: string[]; why: string }[]
export const TESTED_TREE_PREFIX: string

export function areaTag(area: Area): string
export function globToRegExp(glob: string): RegExp
export function classifyFile(file: string, options?: { docsImported?: boolean }): ClassifiedFile
export function runtimeEffect(
  changedFiles: string[],
  options?: { docsImported?: boolean },
): { effect: boolean; files: string[] }
export function specPattern(file: string): string
export function tagPattern(tag: string): string
export function planChanges(changedFiles: string[], lookups?: Lookups): Plan
export function selection(options: { core: boolean; areas: Area[]; specs: string[]; visual: boolean }): E2ePlan
export function decide(facts: PlanFacts): Plan
export function summary(workflow: 'tester' | 'nettlesertester', plan: Plan): string
export function changedFilesBetween(from: string, to: string): string[]
export function lookUpRepo(changedFiles: string[]): Lookups
export function planBetween(from: string, to: string): Plan
export function testedTreeArtifact(tree: string): string
export function trustedMarker(artifacts: MarkerArtifact[], repositoryId: number): MarkerArtifact | null
export function commandFor(
  step: 'lint' | 'enhetstester' | 'nettlesertester',
  plan: Plan,
  env?: { SHARD?: string; TEST_LIST?: string },
): string[]

/** Den delen av JSON-rapporten fra `playwright test --list --reporter=json` som trengs. */
export interface ListedSuite {
  title: string
  specs?: { title: string; file: string; tests: { projectName: string }[] }[]
  suites?: ListedSuite[]
}
export function shardTestList(report: { suites?: ListedSuite[] }, shard: number, total: number): string[] | null
