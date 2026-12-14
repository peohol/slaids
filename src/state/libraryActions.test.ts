import { describe, expect, it } from 'vitest'
import { keepAsCopy } from './libraryActions'
import { repository } from '../persistence/activeRepository'
import { createPresentation } from '../domain/presentation'
import type { AssetRef } from '../domain/types'

describe('keepAsCopy', () => {
  it('lagrer brukerens versjon som en ny presentasjon og lar originalen stå', async () => {
    const original = createPresentation({ title: 'Original' })
    await repository.savePresentation(original)
    const mine = { ...original, title: 'Min versjon' }

    const copy = await keepAsCopy(mine)

    expect(copy.id).not.toBe(original.id)
    expect((await repository.loadPresentation(copy.id)).title).toBe('Min versjon (kopi)')
    expect((await repository.loadPresentation(original.id)).title).toBe('Original')
  })

  it('sier hva som går når en fil er slettet sammen med originalen, og etterlater ingen halv kopi', async () => {
    // En fil dokumentet nevner, men som ikke finnes i lagringen lenger – slik
    // det blir når originalen er slettet for godt i en annen fane.
    const gone: AssetRef = {
      id: 'asset-borte',
      name: 'figur.svg',
      mimeType: 'image/svg+xml',
      byteSize: 42,
      width: 100,
      height: 80,
      isVector: true,
    }
    const mine = { ...createPresentation({ title: 'Med bilde' }), assets: [gone] }
    const before = (await repository.listPresentations()).length

    // Ikke bibliotekets råd om å fjerne filen og prøve igjen: det kan ikke
    // følges i en editor som ikke kan lagre.
    await expect(keepAsCopy(mine)).rejects.toThrow(/«figur\.svg» er slettet sammen med originalen.*Ikke nå/)
    expect(await repository.listPresentations()).toHaveLength(before)
  })
})
