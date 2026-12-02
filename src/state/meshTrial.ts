/**
 * Prøven av mesh-gradienter før de er sluppet (§ 14.2, «Innføring»).
 *
 * `?mesh` i adressen slår mesh-gradientene på i denne fanen – og bare når appen
 * lagrer lokalt i nettleseren. Med en konto (Supabase) skjer ingenting: en
 * mesh-gradient skal ikke kunne nå et ekte dokument, en annen enhet eller
 * serveren før alle deler håndterer den. Valget huskes i fanen, så en omlasting
 * beholder det, og prøven lagrer i sin egen database, adskilt fra dokumentene en
 * vanlig fane åpner. Fjernes når mesh-gradientene slås på overalt.
 */

import { enableMeshFillsTrial } from '../domain/fill'
import { separateLocalDatabase, storageMode } from '../persistence/activeRepository'
import { scopeDocumentPrefs } from './prefs'

export const MESH_TRIAL_PARAM = 'mesh'
const REMEMBERED = 'slaids:mesh'
/**
 * Prøvens egen database. Presentasjoner og bibliotek med mesh-gradienter
 * lagres der og ikke i appens vanlige, så en vanlig fane – som avviser dem –
 * aldri møter et dokument den ikke kan åpne.
 */
export const MESH_TRIAL_DATABASE = 'slaids-mesh'

function remembered(): boolean {
  try {
    return sessionStorage.getItem(REMEMBERED) === '1'
  } catch {
    return false
  }
}

function remember(): void {
  try {
    sessionStorage.setItem(REMEMBERED, '1')
  } catch {
    // Uten lagring varer prøven til fanen lastes på nytt.
  }
}

/** Slå på prøven når den er bedt om og lagringen er lokal. Kjøres før første render. */
export function startMeshTrial(search: string): boolean {
  if (storageMode() !== 'local') return false
  const asked = new URLSearchParams(search).has(MESH_TRIAL_PARAM)
  if (!asked && !remembered()) return false
  if (asked) remember()
  separateLocalDatabase(MESH_TRIAL_DATABASE)
  scopeDocumentPrefs(MESH_TRIAL_DATABASE)
  enableMeshFillsTrial()
  return true
}
