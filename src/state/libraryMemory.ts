/**
 * Det biblioteket viste sist, så det kan vises igjen straks brukeren kommer
 * tilbake fra editoren.
 *
 * Biblioteket monteres på nytt hver gang editoren lukkes. Uten dette minnet
 * startet det fra «Alle», øverst i listen og med «Laster …» til listen kom
 * tilbake. Nå vises forrige liste med samme utvalg og rulleposisjon med en
 * gang, mens den oppdateres i bakgrunnen (`IMPLEMENTATION_PLAN.md` § 21,
 * «Arbeidsposisjon»).
 *
 * Bare i minnet: det er visningstilstand for denne fanen, ikke data. Minnet
 * hører til brukeren det ble laget for, og tømmes ved utlogging
 * (`clearUserScopedState`), så neste bruker i samme nettleser aldri ser forrige
 * brukers bibliotek.
 */

import type { Folder, PresentationSummary } from '../domain/types'

/** Hvilken av lagerets lister biblioteket viser. */
export type LibraryScope = { kind: 'all' } | { kind: 'folder'; id: string } | { kind: 'trash' }

export const ALL_PRESENTATIONS: LibraryScope = { kind: 'all' }

export interface LibrarySnapshot {
  summaries: PresentationSummary[]
  folders: Folder[]
  trashed: PresentationSummary[]
  scope: LibraryScope
  scrollTop: number
}

let remembered: { owner: string | null; snapshot: LibrarySnapshot } | null = null

/** Det som ble vist sist for denne brukeren, eller `null`. */
export function recallLibrary(owner: string | null): LibrarySnapshot | null {
  return remembered && remembered.owner === owner ? remembered.snapshot : null
}

export function rememberLibrary(owner: string | null, snapshot: LibrarySnapshot): void {
  remembered = { owner, snapshot }
}

/** Rulleposisjonen alene: den endres for ofte til å bygge hele øyeblikksbildet på nytt. */
export function rememberLibraryScroll(owner: string | null, scrollTop: number): void {
  if (remembered && remembered.owner === owner) {
    remembered = { owner, snapshot: { ...remembered.snapshot, scrollTop } }
  }
}

export function forgetLibrary(): void {
  remembered = null
}

/**
 * Utvalget slik det kan vises: en mappe som ikke lenger finnes (slettet her,
 * i en annen fane eller av en agent), blir «Alle».
 */
export function visibleScope(scope: LibraryScope, folders: readonly Folder[]): LibraryScope {
  return scope.kind === 'folder' && !folders.some((folder) => folder.id === scope.id)
    ? ALL_PRESENTATIONS
    : scope
}
