/**
 * Temamaler i bruk: malens logo kopieres inn i presentasjonens eget fillager,
 * og en kopi som ikke blir brukt, tas tilbake – men aldri en fil
 * presentasjonen hadde fra før. En egen mal kan endres fra presentasjonen den
 * er tatt i bruk i, og presentasjonens tema kan settes tilbake etterpå.
 */

import { describe, expect, it, vi } from 'vitest'
import {
  registerAsset,
  removeThemeLogo,
  replaceAssetUses,
  setSectionBackgroundColor,
  setTheme,
  setThemeLogo,
} from '../../domain/commands'
import { createPresentation } from '../../domain/presentation'
import { err, ok, type Result } from '../../domain/result'
import { themeTemplateContent, type ThemeTemplate } from '../../domain/themeTemplate'
import type { AssetRef, Presentation } from '../../domain/types'
import type { UploadedAsset } from '../../state/assetUpload'
import {
  applyThemeTemplateToOpenDeck,
  RESTORED_WITHOUT_LOGO,
  restorableTheme,
  restoreTheme,
  retainRestoreLogo,
  saveThemeAsTemplate,
  startInThemeTemplate,
  themeRestorePoint,
  updateThemeTemplateFromDeck,
  type ThemeTemplateDependencies,
} from './themeTemplates'

const SOURCE_LOGO: AssetRef = {
  id: 'a_source',
  name: 'logo.png',
  mimeType: 'image/png',
  byteSize: 4,
  width: 200,
  height: 100,
  isVector: false,
}

const COPY: AssetRef = { ...SOURCE_LOGO, id: 'a_copy' }

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

function sourceDeck(): Presentation {
  const base = createPresentation({ title: 'Kilde' })
  return unwrap(setThemeLogo(unwrap(registerAsset(base, SOURCE_LOGO)), SOURCE_LOGO.id))
}

function templateOf(deck: Presentation): ThemeTemplate {
  return {
    id: 'tt_1',
    name: 'Firma',
    visibility: 'shared',
    own: false,
    content: themeTemplateContent(deck).content,
    createdAt: '2026-11-11T10:00:00.000Z',
    updatedAt: '2026-11-11T10:00:00.000Z',
  }
}

/** En editor med én åpen presentasjon, som kan byttes underveis. */
function editor(initial: Presentation | null) {
  const state = {
    presentation: initial,
    assetReplacements: new Map<string, string>() as ReadonlyMap<string, string>,
    retainedAssets: new Map<string, readonly string[]>(),
    retainAssets: vi.fn((owner: string, ids: readonly string[]) => {
      if (ids.length === 0) state.retainedAssets.delete(owner)
      else state.retainedAssets.set(owner, ids)
    }),
    run: vi.fn((_label: string, command: (p: Presentation) => Result<Presentation>) => {
      if (!state.presentation) return false
      const result = command(state.presentation)
      if (!result.ok) return false
      state.presentation = result.value
      return true
    }),
  }
  return state
}

function dependencies(
  state: ReturnType<typeof editor>,
  options: {
    reused?: boolean
    during?: () => void
    logo?: Blob | null
    refuse?: boolean
    saveFails?: boolean
    defaultFails?: boolean
  } = {},
) {
  const created: { template: unknown; logo: Blob | null }[] = []
  const updated: { template: unknown; logo: Blob | null }[] = []
  const deps = {
    store: { getState: () => state } as unknown as ThemeTemplateDependencies['store'],
    discard: vi.fn(async () => {}),
    storeFile: vi.fn(async (_presentation: Presentation, file: File) => {
      options.during?.()
      if (options.refuse) return err('INVALID_IMAGE', 'Bildefilen kunne ikke leses.')
      expect(file.type).toBe('image/png')
      return ok<UploadedAsset>({ ref: COPY, reused: options.reused ?? false })
    }),
    templates: {
      listThemeTemplates: vi.fn(async () => []),
      createThemeTemplate: vi.fn(async (template: unknown, logo: Blob | null) => {
        created.push({ template, logo })
      }),
      updateThemeTemplate: vi.fn(async (template: unknown, logo: Blob | null) => {
        updated.push({ template, logo })
      }),
      getThemeTemplateLogo: vi.fn(async () => (options.logo === undefined ? new Blob(['png!']) : options.logo)),
      deleteThemeTemplate: vi.fn(async () => {}),
    },
    library: {
      getAsset: vi.fn(async (id: string) => (id === SOURCE_LOGO.id ? { ref: SOURCE_LOGO, blob: new Blob(['png!']) } : null)),
      savePresentation: vi.fn(async () => {
        if (options.saveFails) throw new Error('nett nede')
      }),
      getUserSettings: vi.fn(),
    },
    chooseDefault: vi.fn(async (_id: string | null) => {
      if (options.defaultFails) throw new Error('innstillingen ble avvist')
    }),
  } satisfies ThemeTemplateDependencies
  return { deps, created, updated }
}

describe('saveThemeAsTemplate', () => {
  it('lagrer temaet med en egen kopi av logofilen', async () => {
    const { deps, created } = dependencies(editor(null))
    const { template: saved, defaultChosen } = await saveThemeAsTemplate(
      sourceDeck(),
      { name: '  Firma  ', visibility: 'shared' },
      deps,
    )
    expect(saved).toMatchObject({ name: 'Firma', visibility: 'shared', own: true })
    expect(defaultChosen).toBe(false)
    expect(deps.chooseDefault).not.toHaveBeenCalled()
    expect(created).toHaveLength(1)
    expect(created[0].logo).toBeInstanceOf(Blob)
    expect(deps.library.getAsset).toHaveBeenCalledWith(SOURCE_LOGO.id)
  })

  it('gjør malen til standard når det er bedt om', async () => {
    const { deps } = dependencies(editor(null))
    const { template, defaultChosen } = await saveThemeAsTemplate(
      sourceDeck(),
      { name: 'Firma', visibility: 'private', asDefault: true },
      deps,
    )
    expect(defaultChosen).toBe(true)
    expect(deps.chooseDefault).toHaveBeenCalledWith(template.id)
  })

  it('svarer med den lagrede malen også når standardvalget feiler, så den ikke lages to ganger', async () => {
    const { deps, created } = dependencies(editor(null), { defaultFails: true })
    const { template, defaultChosen } = await saveThemeAsTemplate(
      sourceDeck(),
      { name: 'Firma', visibility: 'private', asDefault: true },
      deps,
    )
    expect(defaultChosen).toBe(false)
    expect(template.name).toBe('Firma')
    expect(created).toHaveLength(1)
  })

  it('lagrer ingenting uten navn, eller når logofilen ikke kan leses', async () => {
    const { deps, created } = dependencies(editor(null))
    await expect(saveThemeAsTemplate(sourceDeck(), { name: '   ', visibility: 'private' }, deps)).rejects.toThrow(/navn/)
    deps.library.getAsset.mockResolvedValueOnce(null)
    await expect(saveThemeAsTemplate(sourceDeck(), { name: 'X', visibility: 'private' }, deps)).rejects.toThrow(/Logofilen/)
    expect(created).toHaveLength(0)
  })
})

describe('applyThemeTemplateToOpenDeck', () => {
  it('kopierer logoen inn og setter tema, farger og logo i ett angresteg', async () => {
    const state = editor(createPresentation({ title: 'Mål' }))
    const { deps } = dependencies(state)
    expect(await applyThemeTemplateToOpenDeck(templateOf(sourceDeck()), deps)).toBe('set')
    expect(state.run).toHaveBeenCalledTimes(1)
    expect(state.presentation?.assets.map((asset) => asset.id)).toEqual([COPY.id])
    expect(state.presentation?.theme.logo?.assetId).toBe(COPY.id)
    expect(deps.discard).not.toHaveBeenCalled()
  })

  it('tar kopien tilbake når en annen presentasjon er åpnet i mellomtiden', async () => {
    const state = editor(createPresentation({ title: 'Mål' }))
    const { deps } = dependencies(state, {
      during: () => {
        state.presentation = createPresentation({ title: 'En annen' })
      },
    })
    expect(await applyThemeTemplateToOpenDeck(templateOf(sourceDeck()), deps)).toBe('moved-on')
    expect(deps.discard).toHaveBeenCalledWith([COPY.id])
  })

  it('sletter aldri en fil presentasjonen hadde fra før', async () => {
    const state = editor(createPresentation({ title: 'Mål' }))
    const { deps } = dependencies(state, {
      reused: true,
      during: () => {
        state.presentation = createPresentation({ title: 'En annen' })
      },
    })
    expect(await applyThemeTemplateToOpenDeck(templateOf(sourceDeck()), deps)).toBe('moved-on')
    expect(deps.discard).toHaveBeenCalledWith([])
  })

  it('stopper når logoen i malen er borte eller avvises, uten å endre noe', async () => {
    for (const options of [{ logo: null }, { refuse: true }]) {
      const state = editor(createPresentation({ title: 'Mål' }))
      const before = state.presentation
      const { deps } = dependencies(state, options)
      expect(await applyThemeTemplateToOpenDeck(templateOf(sourceDeck()), deps)).toBe('refused')
      expect(state.presentation).toBe(before)
    }
  })

  it('bruker en mal uten logo uten å røre fillageret', async () => {
    const state = editor(sourceDeck())
    const { deps } = dependencies(state)
    expect(await applyThemeTemplateToOpenDeck(templateOf(createPresentation({ title: 'Ren' })), deps)).toBe('set')
    expect(deps.storeFile).not.toHaveBeenCalled()
    expect(state.presentation?.theme.logo).toBeUndefined()
  })
})

describe('startInThemeTemplate', () => {
  it('gir en ny presentasjon malen og lagrer den', async () => {
    const { deps } = dependencies(editor(null))
    const started = unwrap(await startInThemeTemplate(createPresentation({ title: 'Ny' }), templateOf(sourceDeck()), deps))
    expect(started.theme.logo?.assetId).toBe(COPY.id)
    expect(deps.library.savePresentation).toHaveBeenCalledWith(started)
  })

  it('tar kopien tilbake når lagringen feiler', async () => {
    const { deps } = dependencies(editor(null), { saveFails: true })
    await expect(
      startInThemeTemplate(createPresentation({ title: 'Ny' }), templateOf(sourceDeck()), deps),
    ).rejects.toThrow(/nett nede/)
    expect(deps.discard).toHaveBeenCalledWith([COPY.id])
  })
})

describe('updateThemeTemplateFromDeck', () => {
  const own = (deck: Presentation): ThemeTemplate => ({ ...templateOf(deck), own: true })

  it('erstatter innholdet, navnet og synligheten, og beholder id-en og når malen ble laget', async () => {
    const { deps, updated } = dependencies(editor(null))
    const before = own(createPresentation({ title: 'Ren' }))
    const deck = unwrap(setTheme(sourceDeck(), { boxShadows: false }))
    const result = await updateThemeTemplateFromDeck(before, deck, { name: '  Ny   tittel ', visibility: 'private' }, deps)
    expect(result).toMatchObject({ id: before.id, createdAt: before.createdAt, name: 'Ny tittel', visibility: 'private', own: true })
    expect(result.content).toEqual(themeTemplateContent(deck).content)
    expect(result.updatedAt > before.updatedAt).toBe(true)
    expect(updated).toHaveLength(1)
    expect(updated[0].template).not.toHaveProperty('createdAt')
    expect(updated[0].logo).toBeInstanceOf(Blob)
  })

  it('tar logoen bort fra malen når presentasjonen ikke har noen', async () => {
    const { deps, updated } = dependencies(editor(null))
    const result = await updateThemeTemplateFromDeck(
      own(sourceDeck()),
      createPresentation({ title: 'Ren' }),
      { name: 'Firma', visibility: 'shared' },
      deps,
    )
    expect(result.content.logo).toBeNull()
    expect(updated[0].logo).toBeNull()
    expect(deps.library.getAsset).not.toHaveBeenCalled()
  })

  it('endrer ingenting uten navn, i en annens mal, eller når logofilen ikke kan leses', async () => {
    const { deps, updated } = dependencies(editor(null))
    const deck = sourceDeck()
    await expect(updateThemeTemplateFromDeck(own(deck), deck, { name: ' ', visibility: 'shared' }, deps)).rejects.toThrow(/navn/)
    await expect(updateThemeTemplateFromDeck(templateOf(deck), deck, { name: 'X', visibility: 'shared' }, deps)).rejects.toThrow(/Bare den/)
    deps.library.getAsset.mockResolvedValueOnce(null)
    await expect(updateThemeTemplateFromDeck(own(deck), deck, { name: 'X', visibility: 'shared' }, deps)).rejects.toThrow(/Logofilen/)
    expect(updated).toHaveLength(0)
  })
})

describe('restoreTheme', () => {
  it('setter tema, forsidens farger og logo tilbake etter at en mal er brukt, i ett angresteg', async () => {
    const themed = unwrap(setTheme(sourceDeck(), { boxShadows: false }))
    const original = unwrap(setSectionBackgroundColor(themed, themed.slides[0].id, '#123456'))
    const state = editor(original)
    const { deps } = dependencies(state)
    const point = themeRestorePoint(original)
    expect(await applyThemeTemplateToOpenDeck(templateOf(createPresentation({ title: 'Ren' })), deps)).toBe('set')
    expect(state.presentation?.theme.logo).toBeUndefined()

    state.run.mockClear()
    expect(restoreTheme(point, deps)).toBe('restored')
    expect(state.run).toHaveBeenCalledTimes(1)
    expect(themeTemplateContent(state.presentation!)).toEqual(themeTemplateContent(original))
  })

  it('finner logoen der den står etter at filen er byttet ut uten angresteg, også i flere ledd', () => {
    const original = sourceDeck()
    const point = themeRestorePoint(original)
    // Optimaliseringen bytter logofilen ut og fjerner den gamle fra presentasjonen.
    const optimized: AssetRef = { ...SOURCE_LOGO, id: 'a_optimized', byteSize: 2 }
    const replaced = unwrap(replaceAssetUses(original, { fromId: SOURCE_LOGO.id, to: optimized }))
    expect(replaced.assets.map((asset) => asset.id)).toEqual([optimized.id])
    const state = editor(unwrap(setTheme(unwrap(removeThemeLogo(replaced)), { boxShadows: false })))
    state.assetReplacements = new Map([[SOURCE_LOGO.id, 'a_merged'], ['a_merged', optimized.id]])
    const { deps } = dependencies(state)

    expect(restorableTheme(point, state.presentation!, state.assetReplacements)).toMatchObject({
      logoAssetId: optimized.id,
      logoMissing: false,
    })
    expect(restoreTheme(point, deps)).toBe('restored')
    expect(state.presentation?.theme.logo?.assetId).toBe(optimized.id)
    expect(state.presentation?.theme.boxShadows).toBe(original.theme.boxShadows)
    // Det gjenopprettede temaet er det punktet beskriver: ingenting igjen å gjenopprette.
    const usable = restorableTheme(point, state.presentation!, state.assetReplacements)
    expect(themeTemplateContent(state.presentation!)).toEqual({ content: usable.content, logoAssetId: usable.logoAssetId })
  })

  it('holder logofilen hel for den som eier punktet, og slipper den igjen', () => {
    const state = editor(sourceDeck())
    const { deps } = dependencies(state)
    retainRestoreLogo('eier', themeRestorePoint(sourceDeck()), deps)
    expect(state.retainedAssets.get('eier')).toEqual([SOURCE_LOGO.id])
    retainRestoreLogo('eier', null, deps)
    expect(state.retainedAssets.has('eier')).toBe(false)
  })

  it('setter resten av temaet tilbake når logofilen er slettet for godt, og sier fra', () => {
    const original = sourceDeck()
    const point = themeRestorePoint(original)
    const withoutLogo = unwrap(removeThemeLogo(unwrap(setTheme(original, { boxShadows: false }))))
    const gone = { ...withoutLogo, assets: withoutLogo.assets.filter((asset) => asset.id !== SOURCE_LOGO.id) }
    const state = editor(gone)
    const { deps } = dependencies(state)
    expect(restoreTheme(point, deps)).toBe('restored-without-logo')
    expect(RESTORED_WITHOUT_LOGO).toMatch(/slettet/)
    expect(state.run).toHaveBeenCalledTimes(1)
    expect(state.presentation?.theme.boxShadows).toBe(original.theme.boxShadows)
    expect(state.presentation?.theme.logo).toBeUndefined()
  })

  it('rører ikke en annen presentasjon', () => {
    const state = editor(createPresentation({ title: 'En annen' }))
    const { deps } = dependencies(state)
    expect(restoreTheme(themeRestorePoint(sourceDeck()), deps)).toBe('moved-on')
    expect(state.run).not.toHaveBeenCalled()
  })
})
