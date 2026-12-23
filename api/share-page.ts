/**
 * Vercel-inngangen til delingssiden (`src/server/share/sharePage.ts`).
 *
 * Som `api/agent/v1.ts`: én statisk funksjon som importerer en ferdig bundel,
 * og som bare nås gjennom rewritene for `/s/` i `vercel.json`. Nettlesere sier
 * selv fra at de åpner en side (`Sec-Fetch-Dest`) og får den statiske siden
 * direkte, så åpning av en delt presentasjon er aldri avhengig av denne
 * funksjonen. Den andre rewriten tar tjenester som henter lenken med en ekte
 * nettlesermotor, for eksempel iMessage.
 */

import { serveSharePage } from '../src/server/generated/sharePage.js'

export default {
  fetch(request: Request): Promise<Response> {
    return serveSharePage(request)
  },
}
