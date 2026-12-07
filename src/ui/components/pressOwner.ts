/**
 * Ting et trykk tilhører, i stedet for å bla i presentasjonen.
 *
 * Lenker og knapper på en side er sidens; spillerens egne kontroller er
 * spillerens; og en miniapp som kjører, eier alt i rammen sin. Alt annet er
 * sliden, og et trykk på sliden blar. Brukes av presentasjonsmodus og av
 * avspillingen av presentasjonstrinn i editoren, så regelen er den samme.
 */
export const OWNS_ITS_PRESS =
  'a, button, [role="button"], .interactive-runtime, .present-controls, .video-surface, .video-large'

/** Mellomrom eller Enter på en knapp eller lenke er et trykk på den, ikke et sidebytte. */
export function isPressOnOwner(event: KeyboardEvent): boolean {
  if (event.key !== ' ' && event.key !== 'Enter') return false
  return event.target instanceof Element && event.target.closest(OWNS_ITS_PRESS) !== null
}
