/**
 * Arbeidsposisjonen: hvor brukeren sist var i appen – i biblioteket, eller i en
 * presentasjon på en bestemt slide (`IMPLEMENTATION_PLAN.md` § 21,
 * «Arbeidsposisjon»).
 *
 * Navigasjonstilstand, ikke presentasjonsdata: den lagres ved siden av
 * dokumentet (én rad per bruker i Supabase, én innstilling i IndexedDB), kan
 * ikke angres, og brukes bare når appen startes. En annen enhet som allerede er
 * åpen, følger den ikke.
 */

export type WorkPosition =
  | { surface: 'library' }
  | { surface: 'presentation'; presentationId: string; slideId: string | null }

export const LIBRARY_POSITION: WorkPosition = { surface: 'library' }

const nonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.length > 0

/**
 * En lagret posisjon slik den kan stoles på, eller `null` når det som er
 * lagret, ikke er en posisjon. Et ukjent eller ufullstendig innhold gir
 * biblioteket heller enn en feil: å starte der er alltid trygt.
 */
export function parseWorkPosition(value: unknown): WorkPosition | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  if (record.surface === 'library') return LIBRARY_POSITION
  if (record.surface === 'presentation' && nonEmptyString(record.presentationId)) {
    return {
      surface: 'presentation',
      presentationId: record.presentationId,
      slideId: nonEmptyString(record.slideId) ? record.slideId : null,
    }
  }
  return null
}

export function sameWorkPosition(a: WorkPosition | null, b: WorkPosition | null): boolean {
  if (a === null || b === null) return a === b
  if (a.surface === 'library' || b.surface === 'library') return a.surface === b.surface
  return a.presentationId === b.presentationId && a.slideId === b.slideId
}
