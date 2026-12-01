/**
 * PDF-eksportens oppslag mot Supabase.
 *
 * Presentasjonen, visningsvalgene og filene leses gjennom det samme depotet som
 * agent-API-et bruker, låst til den innloggede brukeren som eier. En id i
 * forespørselen kan derfor bare peke på brukerens egne presentasjoner; en
 * presentasjon som finnes hos noen andre, er «ikke funnet».
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { RepositoryNotFoundError } from '../../persistence/repository'
import { isActiveAccess, readUserAccess } from '../../persistence/slaidsUsers'
import { SupabaseSlaidsRepository } from '../../persistence/supabaseRepository'
import type { PdfExportDeps } from './pdf'

export function supabasePdfExportLookups(client: SupabaseClient): Pick<PdfExportDeps, 'isActiveUser' | 'load'> {
  return {
    isActiveUser: async (userId) => isActiveAccess(await readUserAccess(client, userId)),
    async load(userId, presentationId) {
      const repository = new SupabaseSlaidsRepository(() => client, userId)
      try {
        const [presentation, settings] = await Promise.all([
          repository.loadPresentation(presentationId),
          repository.getUserSettings(userId),
        ])
        return {
          presentation,
          citationStyle: settings.citationStyle,
          includeReferencesInProgress: settings.includeReferencesInProgress,
          assets: repository,
        }
      } catch (error) {
        if (error instanceof RepositoryNotFoundError) return null
        throw error
      }
    },
  }
}
