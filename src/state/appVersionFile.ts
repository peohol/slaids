/**
 * Avtalen mellom bygget og appen om hvilken versjon av Slaids som er ute.
 *
 * Bygget (`scripts/appVersionPlugin.ts`) skriver versjonen to steder: som en
 * `<meta>` i HTML-siden, som er versjonen fanen kjører, og som en liten fil
 * ved siden av, som alltid er den siste utrullingen. Er de ulike, kjører fanen
 * gammel kode (sak #261). Denne filen er det eneste stedet navnene står.
 */

/** Filen med den utrullede versjonen, relativt til appens rot. */
export const APP_VERSION_FILE = 'version.json'

/** `<meta name=…>` som sier hvilken versjon siden ble bygget som. */
export const APP_VERSION_META = 'slaids-version'

export interface AppVersionFile {
  version: string
}

/** Versjonen i filen, eller `null` når innholdet ikke er en slik fil. */
export function parseAppVersionFile(content: unknown): string | null {
  if (!content || typeof content !== 'object') return null
  const version = (content as Partial<AppVersionFile>).version
  return typeof version === 'string' && version.length > 0 ? version : null
}
