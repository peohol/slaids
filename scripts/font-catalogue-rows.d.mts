// Typene til de rene funksjonene i `font-catalogue-rows.mjs`, for testene.

export type CatalogueRow = [string, string, number, number[], string[], number | null]

export interface FamilyMetadata {
  family: string
  category: string
  popularity: number
  weights: number[]
  subsets: string[]
}

export type Measurement = { advance: number | null } | { failed: string }

export const CATALOGUE_COLUMNS: readonly string[]

export function mergeCatalogueRows(
  metadata: readonly FamilyMetadata[],
  measurements: ReadonlyMap<string, Measurement>,
  previous: readonly CatalogueRow[] | null,
): { rows: CatalogueRow[]; failed: string[]; retained: string[] }

export function measurementsTooBroken(failedCount: number, total: number): boolean
