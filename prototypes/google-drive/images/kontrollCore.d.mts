/** Typer for `kontrollCore.mjs` (ren JavaScript for nettleseren), så TypeScript-testene kan bruke den. */

export interface BrowserDriveReference {
  provider: 'google-drive'
  fileId: string
  resourceKey?: string
}

export type BrowserParseResult = { ok: true; value: BrowserDriveReference } | { ok: false; message: string }

export const LH3_HOST: string
export function isDriveFileId(value: unknown): value is string
export function isDriveResourceKey(value: unknown): value is string
export function parseDriveLink(text: string): BrowserParseResult
export function assertDriveReference(source: unknown): BrowserDriveReference
export function lh3Url(source: BrowserDriveReference, width: number, options?: { includeKey?: boolean }): string
export function thumbnailUrl(source: BrowserDriveReference, width: number, options?: { includeKey?: boolean }): string
export function usercontentUrl(source: BrowserDriveReference, options?: { includeKey?: boolean }): string
export function redactUrl(text: string): string
export function probeRasterFormat(bytes: Uint8Array): string | null

export const FETCH_LIMITS: { timeoutMs: number; maxBytes: number }
export const MATCH_TOLERANCE: number
export const DISTINCT_MIN: number

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
export function coverSourceRect(
  natural: { width: number; height: number },
  frame: { width: number; height: number },
  focus: { x: number; y: number },
): Rect
export function meanDifference(a: number[][], b: number[][]): number
export function judgeRegion(
  actual: number[][],
  expected: number[][],
  blank: number[][],
): { verdict: 'match' | 'mismatch' | 'inconclusive'; difference: number; distinctness: number }
export function solidSamples(color: number[], grid?: number): number[][]
