/**
 * Delingssiden, klar til å bygges til én fil for Vercel.
 *
 * Appens ferdigbygde HTML-side bakes inn i bundelen. Den viser til filer med
 * navn som endres for hvert bygg, så siden og filene må komme fra samme bygg;
 * derfor bygges denne etter appen (`build:app` i `package.json`).
 */

import appPage from '../../../dist/index.html?raw'
import { sharePage } from './sharePage'

// For sjekken i `scripts/check-share-page-bundle.mjs`.
export { withLinkPreview } from './sharePage'

export function serveSharePage(request: Request): Promise<Response> {
  return sharePage(request, appPage)
}
