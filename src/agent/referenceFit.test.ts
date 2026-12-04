import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUntitledCard } from '../domain/content'
import { fitContextFor } from '../domain/commands'
import { estimateFitChecker } from '../domain/fit'
import { computeLayoutRects, computeMainRect } from '../domain/geometry'
import { createLeaf, createSplit } from '../domain/layout'
import { geometryForTheme } from '../domain/metrics'
import { createPresentation } from '../domain/presentation'
import { contentAt, sectionAt } from '../domain/testDecks'
import type { CitationStyle } from '../domain/references'
import type { Presentation, Rect, RichDoc } from '../domain/types'
import { SlaidsDatabase } from '../persistence/db'
import { DexieSlaidsRepository } from '../persistence/dexieRepository'
import { runOperation } from './registry'
import { docToBlocks } from './text'

let database: SlaidsDatabase

beforeEach(() => {
  database = new SlaidsDatabase('slaids-reference-fit')
})

afterEach(async () => {
  await database.delete()
})

/** Presentasjonen med en annen henvisningsstil, skrevet slik kommandoen skriver den. */
function withStyle(presentation: Presentation, style: CitationStyle): Presentation {
  const { citationStyle: _previous, ...rest } = presentation
  return style === 'author-year' ? { ...rest, citationStyle: style } : rest
}

function fullDeck(style: CitationStyle, targetRect?: Rect) {
  const base: Presentation = withStyle({
    ...createPresentation({ title: 'Full sone', firstSlideHasTitle: false }),
    references: [{ id: 'r_kilde', title: 'Kilde', authors: 'Hansen', year: '2024', url: '' }],
  }, style)
  const card = createUntitledCard()
  const contentFor = (length: number) => {
    const doc: RichDoc = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [
          { type: 'text', text: 'x'.repeat(length) || 'x' },
          ...Array.from({ length: 30 }, () => [
            { type: 'text', text: ' x' },
            { type: 'citation', attrs: { referenceIds: ['r_kilde'] } },
          ]).flat(),
        ],
      }],
    }
    return { ...card, body: { ...card.body, subfields: [{ ...card.body.subfields[0], doc }] } }
  }
  const rect = targetRect ?? computeMainRect(null, geometryForTheme(base.theme))
  const context = fitContextFor({
    ...base,
    slides: [sectionAt(base, 0), { ...contentAt(base, 1), root: createLeaf(contentFor(1)) }],
  })
  let low = 1
  let high = 20000
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (estimateFitChecker(contentFor(middle), rect, context).fits) low = middle
    else high = middle
  }
  expect(estimateFitChecker(contentFor(low), rect, context).fits).toBe(true)
  expect(estimateFitChecker(contentFor(low + 1), rect, context).fits).toBe(false)
  const content = contentFor(low)
  const slide = { ...contentAt(base, 1), root: createLeaf(content) }
  const presentation: Presentation = { ...base, slides: [sectionAt(base, 0), slide] }
  return { presentation, slide, content, rect }
}

describe('agentens henvisningsformat', () => {
  it('avviser et lengre forfatternavn når henvisningen ville skyve tekst ut av en full sone', async () => {
    const repository = new DexieSlaidsRepository(database)
    const { presentation: full } = fullDeck('author-year')
    await repository.savePresentation(full)

    const result = await runOperation({ repository }, 'update_reference', {
      presentationId: full.id,
      referenceId: 'r_kilde',
      title: 'Kilde',
      authors: 'Et mye lengre forfatternavn som krever mer plass i hver eneste henvisning',
      year: '2025',
    })

    expect(result).toMatchObject({ ok: false, error: { code: 'CONTENT_DOES_NOT_FIT' } })
    expect(await repository.loadPresentation(full.id)).toEqual(full)
  })

  it('bruker presentasjonens egen stil i tekstskriving, inspeksjon og validering – ikke brukerens standardvalg', async () => {
    const repository = new DexieSlaidsRepository(database)
    const { presentation, slide, content, rect } = fullDeck('numbered')
    expect(estimateFitChecker(content, rect, fitContextFor(withStyle(presentation, 'author-year'))).fits).toBe(false)
    const empty: Presentation = withStyle({
      ...presentation,
      slides: [presentation.slides[0], {
        ...slide,
        root: { ...slide.root, content: createUntitledCard() },
      }],
    }, 'author-year')
    await repository.savePresentation(empty)
    // Standardvalget gjelder bare nye presentasjoner.
    await repository.updateUserSettings(null, { citationStyle: 'numbered' })
    const context = { repository }
    const input = {
      presentationId: presentation.id,
      slideId: slide.id,
      nodeId: slide.root.id,
      blocks: docToBlocks(content.body.subfields[0].doc),
    }
    expect(await runOperation(context, 'set_zone_text', input)).toMatchObject({
      ok: false, error: { code: 'CONTENT_DOES_NOT_FIT' },
    })
    expect(await repository.loadPresentation(presentation.id)).toEqual(empty)

    expect(await runOperation(context, 'set_citation_style', {
      presentationId: presentation.id, style: 'numbered',
    })).toMatchObject({ ok: true, value: { citationStyle: 'numbered' } })
    expect(await runOperation(context, 'set_zone_text', input)).toMatchObject({ ok: true })

    // Tilbake til forfatter–år ville skjule tekst, så agenten avvises.
    await repository.updateUserSettings(null, { citationStyle: 'author-year' })
    const written = await repository.loadPresentation(presentation.id)
    expect(await runOperation(context, 'set_citation_style', {
      presentationId: presentation.id, style: 'author-year',
    })).toMatchObject({ ok: false, error: { code: 'CONTENT_DOES_NOT_FIT' } })
    expect(await repository.loadPresentation(presentation.id)).toEqual(written)
    for (const operation of ['validate_slide', 'validate_presentation']) {
      const target = operation === 'validate_slide'
        ? { presentationId: presentation.id, slideId: slide.id }
        : { presentationId: presentation.id }
      expect(await runOperation(context, operation, target)).toMatchObject({ ok: true, value: { valid: true } })
    }

    // En person kan likevel velge forfatter–år; da er teksten forminsket, og
    // agentens lesing sier det.
    await repository.savePresentation(withStyle(written, 'author-year'))
    expect(await runOperation(context, 'get_presentation', { presentationId: presentation.id })).toMatchObject({
      ok: true, value: { citationStyle: 'author-year' },
    })
    for (const operation of ['validate_slide', 'validate_presentation']) {
      const target = operation === 'validate_slide'
        ? { presentationId: presentation.id, slideId: slide.id }
        : { presentationId: presentation.id }
      expect(await runOperation(context, operation, target)).toMatchObject({
        ok: true,
        value: { valid: false, issues: expect.arrayContaining([
          expect.objectContaining({ code: 'CONTENT_DOES_NOT_FIT' }),
        ]) },
      })
    }
    expect(await runOperation(context, 'inspect_slide', {
      presentationId: presentation.id, slideId: slide.id,
    })).toMatchObject({
      ok: true,
      value: { zones: expect.arrayContaining([expect.objectContaining({ fits: false })]) },
    })
  })

  it('bruker presentasjonens stil når sonen deles', async () => {
    const repository = new DexieSlaidsRepository(database)
    const base = createPresentation({ title: 'Deling', firstSlideHasTitle: false })
    const geometry = geometryForTheme(base.theme)
    const split = createSplit('x', [1, 1], [createLeaf(), createLeaf()])
    const rect = computeLayoutRects(split, computeMainRect(null, geometry), geometry.gap).get(split.children[0].id)
    if (!rect) throw new Error('Fant ikke den første subsonen.')
    const { presentation: numbered, slide, content } = fullDeck('numbered', rect)
    const presentation = withStyle(numbered, 'author-year')
    expect(estimateFitChecker(content, rect, fitContextFor(presentation)).fits).toBe(false)
    await repository.savePresentation(presentation)
    const input = {
      presentationId: presentation.id, slideId: slide.id, nodeId: slide.root.id,
      axis: 'x', weights: [1, 1], contentFallback: 'delete',
    }
    expect(await runOperation({ repository }, 'split_zone', input)).toMatchObject({
      ok: false, error: { code: 'CONTENT_DOES_NOT_FIT' },
    })
    expect(await repository.loadPresentation(presentation.id)).toEqual(presentation)
    await repository.savePresentation(numbered)
    expect(await runOperation({ repository }, 'split_zone', input)).toMatchObject({ ok: true })
  })

  it('gir en ny presentasjon brukerens standardvalg, eller agentens eget', async () => {
    const repository = new DexieSlaidsRepository(database)
    await repository.updateUserSettings(null, { citationStyle: 'author-year' })
    const standard = await runOperation({ repository }, 'create_presentation', { title: 'Standard' })
    expect(standard).toMatchObject({ ok: true, value: { citationStyle: 'author-year' } })
    const chosen = await runOperation({ repository }, 'create_presentation', { title: 'Valgt', citationStyle: 'numbered' })
    expect(chosen).toMatchObject({ ok: true, value: { citationStyle: 'numbered' } })
    if (!chosen.ok) throw new Error('Presentasjonen ble ikke opprettet.')
    // Nummerert lagres som fravær av feltet.
    const stored = await repository.loadPresentation((chosen.value as { presentationId: string }).presentationId)
    expect(stored).not.toHaveProperty('citationStyle')
  })
})
