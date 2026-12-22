/**
 * Et dekk bygget i testen, importert slik en person importerer en
 * sikkerhetskopi: som det arkivet importen tar imot. Delt av testene som
 * trenger et dekk appen ikke kan lage med noen få klikk.
 */

import { strToU8, zipSync } from 'fflate'
import { expect, type Page } from './fixtures'
import type { Presentation } from '../src/domain/types'

/** Filinnholdet til en fil dekket viser, nøklet på filens id i `deck.assets`. */
export type ArchiveFiles = Readonly<Record<string, Uint8Array | string>>

/** Det arkivet trenger å vite om dekket, så et dokument fra et eldre skjema også kan importeres. */
export type ArchivedDeck = Pick<Presentation, 'id' | 'assets'>

/** Dekket som arkivet importen godtar, med filene det viser. */
export function archiveOf(deck: ArchivedDeck, assetFiles: ArchiveFiles = {}): Buffer {
  const index = deck.assets
    .filter((ref) => ref.id in assetFiles)
    .map((ref) => ({ ...ref, presentationId: deck.id, file: `assets/${ref.id}` }))
  const files: Record<string, Uint8Array> = {
    'manifest.json': strToU8(
      JSON.stringify({ format: 'slaids-backup', version: 1, exportedAt: new Date().toISOString(), presentationCount: 1 }),
    ),
    'assets/index.json': strToU8(JSON.stringify(index)),
    [`presentations/${deck.id}.json`]: strToU8(JSON.stringify(deck)),
  }
  for (const entry of index) {
    const bytes = assetFiles[entry.id]
    files[entry.file] = typeof bytes === 'string' ? strToU8(bytes) : bytes
  }
  return Buffer.from(zipSync(files, { level: 0 }))
}

/** Importer dekket i et tomt bibliotek og åpne det. */
export async function openImportedDeck(
  page: Page,
  deck: ArchivedDeck,
  name = 'dekk.slaids',
  assetFiles: ArchiveFiles = {},
  /** Adressen appen åpnes på, som `/?nokkelbilder`. */
  address = '/',
): Promise<void> {
  await page.goto(address)
  await page.getByTestId('import-input').setInputFiles({ name, mimeType: 'application/zip', buffer: archiveOf(deck, assetFiles) })
  await expect(page.getByTestId('presentation-card')).toHaveCount(1)
  await page.getByTestId('open-presentation').first().click()
}
