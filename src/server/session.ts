/**
 * Hvem som kaller, når kallet kommer fra appen i nettleseren.
 *
 * Administrasjonen og PDF-eksporten tar bare imot den vanlige innloggingen i
 * Slaids: Supabase-tilgangstokenet nettleseren har. Et agenttoken
 * (`slaids_at_…`) er ikke en JWT og slipper aldri videre herfra. Om JWT-en er en
 * vanlig innlogging og ikke en delegering til en agent, avgjør `sessionUser`
 * (se `admin/supabase.ts`).
 */

import { looksLikeJwt } from './agent/oauth'
import { bearerToken } from './agent/tokens'

/** Hvem en innloggingstoken tilhører ifølge Supabase Auth, eller `null`. */
export type SessionUserResolver = (token: string) => Promise<string | null>

export async function authenticateSession(
  sessionUser: SessionUserResolver,
  request: Request,
  logTag: string,
): Promise<string | null> {
  const token = bearerToken(request.headers.get('authorization'))
  if (!token || !looksLikeJwt(token)) return null
  try {
    return await sessionUser(token)
  } catch (error) {
    console.error(`${logTag}: kunne ikke verifisere innloggingen`, error)
    return null
  }
}
