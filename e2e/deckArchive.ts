/**
 * Et dekk bygget i testen, importert slik en person importerer en
 * sikkerhetskopi: som det arkivet importen tar imot. Delt av testene som
 * trenger et dekk appen ikke kan lage med noen få klikk.
 */

import { strToU8, zipSync } from 'fflate'
import { expect, type Page } from './fixtures'
import type { Presentation } from '../src/domain/types'

/** Dekket som arkivet importen godtar. */
export function archiveOf(deck: Presentation): Buffer {
  const files: Record<string, Uint8Array> = {
    'manifest.json': strToU8(
      JSON.stringify({ format: 'slaids-backup', version: 1, exportedAt: new Date().toISOString(), presentationCount: 1 }),
    ),
    'assets/index.json': strToU8('[]'),
    [`presentations/${deck.id}.json`]: strToU8(JSON.stringify(deck)),
  }
  return Buffer.from(zipSync(files, { level: 0 }))
}

/** Importer dekket i et tomt bibliotek og åpne det. */
export async function openImportedDeck(page: Page, deck: Presentation, name = 'dekk.slaids'): Promise<void> {
  await page.goto('/')
  await page.getByTestId('import-input').setInputFiles({ name, mimeType: 'application/zip', buffer: archiveOf(deck) })
  await expect(page.getByTestId('presentation-card')).toHaveCount(1)
  await page.getByTestId('open-presentation').first().click()
}
