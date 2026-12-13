// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { SlaidsDatabase } from '../persistence/db'
import { DexieSlaidsRepository } from '../persistence/dexieRepository'
import { MODULE_UNAVAILABLE_MESSAGE } from './appVersion'
import { FileCleanupError, localCleanupRunner } from './fileCleanup'

// Som i en fane etter en ny utrulling: operasjonens fil finnes ikke lenger (sak #261).
vi.mock('../agent/registry', () => {
  throw new TypeError('Failed to fetch dynamically imported module: /assets/registry-gammel.js')
})

describe('lokal filopprydding når operasjonen ikke kan hentes', () => {
  it('er et avslag med forståelig melding, ikke et ukjent utfall: ingenting er gjort', async () => {
    const run = localCleanupRunner(new DexieSlaidsRepository(new SlaidsDatabase('slaids-cleanup-missing')))
    const failure = await run({ presentationId: 'p', assetIds: ['a'] }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(FileCleanupError)
    expect(failure).toMatchObject({ outcome: 'rejected', message: MODULE_UNAVAILABLE_MESSAGE })
  })
})
