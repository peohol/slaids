/** Det offentlige delings-endepunktet i nettlesertestene. */

import type { BrowserContext } from '@playwright/test'
import { SUPABASE_E2E_URL, SupabaseStub } from './supabaseStub'
import { serveVideoHost } from './videoHost'
import { buildSharedSnapshot } from '../src/domain/sharing'
import type { Presentation } from '../src/domain/types'

const TOKEN = '7d2e3b4c-5e6f-4071-9b8c-0d1e2f3a4b5c'

/**
 * Svar med øyeblikksbildet av `deck`, der hver fil er `svg`. `older` er feltene
 * slik en eldre app publiserte dem. Gir adressen til den delte visningen.
 */
export async function serveSharedDeck(context: BrowserContext, deck: Presentation, svg: string, older: object = {}): Promise<string> {
  await new SupabaseStub().install(context)
  await serveVideoHost(context, 'dist-e2e-supabase')
  const snapshot = { ...buildSharedSnapshot(deck), ...older }
  await context.route(`${SUPABASE_E2E_URL}/functions/v1/slaids-share**`, (route) => {
    const query = new URL(route.request().url()).searchParams
    if (query.get('token') !== TOKEN) return route.fulfill({ status: 404, body: '' })
    const headers = { 'access-control-allow-origin': '*' }
    if (query.get('asset')) return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: svg, headers })
    return route.fulfill({ status: 200, json: snapshot, headers })
  })
  return `/s/${TOKEN}`
}
