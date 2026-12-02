/**
 * Prøven av gradienter før de er sluppet (§ 14.1, «Innføring i etapper»).
 *
 * `?gradienter` i adressen slår gradientene på i denne fanen – og bare når
 * appen lagrer lokalt i nettleseren. Med en konto (Supabase) skjer ingenting:
 * en gradient skal ikke kunne nå et ekte dokument, en annen enhet eller
 * serveren før alle deler håndterer den. Valget huskes i fanen, så en
 * omlasting beholder det. Fjernes når gradientene slås på overalt.
 */

import { enableGradientFillsTrial } from '../domain/fill'
import { storageMode } from '../persistence/activeRepository'

export const GRADIENT_TRIAL_PARAM = 'gradienter'
const REMEMBERED = 'slaids:gradienter'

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
export function startGradientTrial(search: string): boolean {
  if (storageMode() !== 'local') return false
  const asked = new URLSearchParams(search).has(GRADIENT_TRIAL_PARAM)
  if (!asked && !remembered()) return false
  if (asked) remember()
  enableGradientFillsTrial()
  return true
}
