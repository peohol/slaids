/**
 * Delingslenken slik en chattetjeneste ser den.
 *
 * Når noen limer inn en lenke i Teams, Slack, Messenger og lignende, henter
 * tjenesten siden og lager et kort av tittelen og beskrivelsen i HTML-en. Den
 * kjører ikke appen, så tittelen `SharedDeck` setter i nettleseren, når aldri
 * fram dit. Her settes den derfor inn i HTML-en på serveren.
 *
 * Svaret er ellers den samme siden som alle får: en nettleser som skulle havne
 * her, viser presentasjonen som vanlig. Tittelen er den publiserte, hentet
 * gjennom det samme offentlige endepunktet som den delte visningen bruker, så
 * kortet røper ingenting lenken ikke allerede gir. Lenker som ikke virker, og
 * feil underveis, gir siden uendret.
 */

import { sharePageRoute } from '../../routing'
import { fetchSharedTitle } from '../../sharing/shareClient'

/** Tjenestene venter bare noen sekunder; da er et generelt kort bedre enn ingen. */
const TITLE_TIMEOUT_MS = 5000

export async function sharePage(request: Request, appPage: string): Promise<Response> {
  const route = sharePageRoute(new URL(request.url))
  const folder = route.kind === 'shared-folder'
  const token = folder || route.kind === 'shared' ? route.token : null

  let page = appPage
  if (token) {
    const outcome = await fetchSharedTitle(
      folder ? 'folder' : 'presentation',
      token,
      AbortSignal.timeout(TITLE_TIMEOUT_MS),
    )
    const title = outcome.kind === 'ok' ? outcome.value.trim() : ''
    if (title) page = withLinkPreview(appPage, title, folder ? 'Delt mappe i Slaids' : 'Presentasjon i Slaids')
  }

  return new Response(page, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      // En lagret kopi ville vist tittelen etter at delingen er slått av.
      'Cache-Control': 'no-store',
    },
  })
}

/** Appens HTML-side med egen tittel og beskrivelse i stedet for de generelle. */
export function withLinkPreview(appPage: string, title: string, description: string): string {
  const name = escapeHtml(title)
  const tags = [
    `<title>${name} – Slaids</title>`,
    `<meta name="description" content="${description}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Slaids" />`,
    `<meta property="og:title" content="${name}" />`,
    `<meta property="og:description" content="${description}" />`,
  ].join('\n    ')
  return (
    appPage
      .replace(/\s*<meta name="description"[^>]*>/, '')
      // En funksjon, så «$&» og lignende i en tittel ikke tolkes av `replace`.
      .replace(/<title>[^<]*<\/title>/, () => tags)
  )
}

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => HTML_ENTITIES[character])
}
