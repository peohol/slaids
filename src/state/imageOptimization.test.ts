/**
 * The optimiser against a real store, with the pixels faked.
 *
 * What is under test is the order things happen in and what is left behind at
 * every point where they can stop: a new file is stored before anything points
 * at it, the document is saved before anything is deleted, one file failing
 * fails that file alone, and an original is never gone while something still
 * shows it. The pixel work is a stand-in — a runtime without a canvas cannot
 * draw — that hands back a small real picture, which is all the rest needs.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { hashBytes } from '../domain/assetHash'
import { readRasterImage } from '../domain/imageFile'
import { containerWithDoc, createImage, imagePanelOf } from '../domain/content'
import { createLeaf, createSplit } from '../domain/layout'
import { createPresentation } from '../domain/presentation'
import { IMAGE_NODE, imageNode } from '../domain/richdoc'
import { contentAt, sectionAt } from '../domain/testDecks'
import {
  jpegWithExifOrientation,
  pngChunk,
  pngWith,
  pngWithExifOrientation,
  realImages,
  webpWithExifOrientation,
} from '../domain/testImages'
import type { AssetRef, LayoutNode, Presentation, ZoneContent } from '../domain/types'
import { blobToBytes, bytesToBlob } from '../persistence/blob'
import { SlaidsDatabase } from '../persistence/db'
import { DexieSlaidsRepository } from '../persistence/dexieRepository'
import { RepositoryConflictError, type SlaidsRepository } from '../persistence/repository'
import {
  StaleAnalysisError,
  analyzeImages,
  applyImageOptimization,
  hasChanges,
  reclaimReplacedAssets,
  type ImageAnalysis,
  type RasterProcessor,
} from './imageOptimization'
import type { RasterJob, RasterResult } from '../domain/rasterOptimization'
import { createVersionedPresentations, TEST_OWNER_ID } from '../persistence/supabaseTestClient'
import { ASSETS_TABLE } from '../persistence/supabaseRepository'
import { deleteUnusedFiles } from './fileCleanup'

let counter = 0
const databases: SlaidsDatabase[] = []

function freshDatabase(): SlaidsDatabase {
  counter += 1
  const database = new SlaidsDatabase(`slaids-optimize-${counter}`)
  databases.push(database)
  return database
}

function freshRepository(): DexieSlaidsRepository {
  return new DexieSlaidsRepository(freshDatabase())
}

afterEach(async () => {
  while (databases.length > 0) await databases.pop()?.delete()
})

/* ------------------------------------------------------------------ *
 * Fixtures
 * ------------------------------------------------------------------ */

/** A stand-in for a large photograph: bytes nothing decodes, sized like one. */
function bigFile(seed: number, size = 5000): Uint8Array {
  const bytes = new Uint8Array(size)
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 31 + seed) & 0xff
  return bytes
}

function ref(id: string, bytes: Uint8Array, extra: Partial<AssetRef> = {}): AssetRef {
  return {
    id,
    name: `${id}.png`,
    mimeType: 'image/png',
    byteSize: bytes.byteLength,
    width: 4000,
    height: 3000,
    isVector: false,
    ...extra,
  }
}

function deckWith(root: LayoutNode, assets: AssetRef[], sandbox: ZoneContent[] = []): Presentation {
  const base = createPresentation({ title: 'Optimalisering' })
  return {
    ...base,
    assets,
    slides: [sectionAt(base, 0), { ...contentAt(base, 1), title: null, root }],
    sandbox: sandbox.map((content, index) => ({ id: `sb${index}`, content, createdAt: base.createdAt, note: '' })),
  }
}

/** A processor that answers every job with the small real PNG, and remembers the jobs. */
function fakeProcessor(answer: () => Uint8Array = () => realImages.png()): RasterProcessor & { jobs: RasterJob[] } {
  const jobs: RasterJob[] = []
  return {
    jobs,
    process: async (job): Promise<RasterResult> => {
      jobs.push(job)
      return {
        bytes: answer(),
        mimeType: 'image/png',
        width: 3,
        height: 2,
        traits: { hasAlpha: false, photographic: false, lossySource: job.lossySource },
      }
    },
    dispose: () => undefined,
  }
}

async function seed(
  repository: SlaidsRepository,
  presentation: Presentation,
  files: Record<string, Uint8Array>,
): Promise<void> {
  await repository.savePresentation(presentation)
  for (const asset of presentation.assets) {
    const bytes = files[asset.id]
    if (bytes) await repository.putAsset(presentation.id, asset, bytesToBlob(bytes, asset.mimeType))
  }
}

/**
 * Apply against a fake editor: the commit is remembered, the save succeeds
 * unless told otherwise, and `afterSave` behaves the way autosave's does —
 * queued work runs on the next write that lands, and is dropped if none ever
 * does. `saveWorks` lets a test end the outage and let the retry through.
 */
function editorFor(repository: SlaidsRepository, presentation: Presentation, saveResult = true) {
  let current: Presentation = presentation
  let works = saveResult
  const queued: (() => Promise<void>)[] = []

  const save = async (): Promise<boolean> => {
    if (!works) return false
    await repository.savePresentation(current)
    const tasks = queued.splice(0)
    for (const task of tasks) await task()
    return true
  }

  return {
    current: () => current,
    /** The store is well again; the next write lands, as autosave's retry would. */
    saveWorks: (value: boolean) => {
      works = value
    },
    /** What autosave does on a later change or flush. */
    retrySave: save,
    pending: () => queued.length,
    deps: {
      repository,
      // One reader in these tests; the concurrency test gives the reader its own.
      reader: repository,
      current: () => current,
      commit: (next: Presentation) => {
        current = next
      },
      save,
      onceSaved: (task: () => Promise<void>) => {
        queued.push(task)
      },
    },
  }
}

function panelAssetIds(presentation: Presentation): (string | null)[] {
  const root = contentAt(presentation, 1).root
  const leaves = root.kind === 'split' ? root.children : [root]
  return leaves.map((leaf) =>
    leaf.kind === 'leaf' && leaf.content ? (imagePanelOf(leaf.content)?.assetId ?? null) : null,
  )
}

/** The attributes of the first inline image in the deck, wherever it sits. */
function inlineImageAttrs(presentation: Presentation): Record<string, unknown> | null {
  let found: Record<string, unknown> | null = null
  const walk = (value: unknown): void => {
    if (found || !value || typeof value !== 'object') return
    if (Array.isArray(value)) {
      for (const item of value) walk(item)
      return
    }
    const node = value as Record<string, unknown>
    if (node.type === IMAGE_NODE && node.attrs && typeof node.attrs === 'object') {
      found = node.attrs as Record<string, unknown>
      return
    }
    for (const item of Object.values(node)) walk(item)
  }
  walk(presentation.slides)
  return found
}

function optimizedOf(analysis: ImageAnalysis, assetId: string) {
  const item = analysis.items.find((entry) => entry.plan.ref.id === assetId)
  if (!item || item.outcome.kind !== 'optimized') throw new Error(`${assetId} ble ikke optimalisert`)
  return item.outcome
}

/* ------------------------------------------------------------------ *
 * Analysis
 * ------------------------------------------------------------------ */

describe('analysing', () => {
  it('produces the result without writing anything, and reports what it would save', async () => {
    const repository = freshRepository()
    const original = bigFile(1)
    const deck = deckWith(createLeaf(createImage('a_big')), [ref('a_big', original, { aiGenerated: true })])
    await seed(repository, deck, { a_big: original })
    const processor = fakeProcessor()
    const progress = vi.fn()

    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor, onProgress: progress })

    // A 4:3 file behind a wider frame: cropped, and far larger than needed.
    const outcome = optimizedOf(analysis, 'a_big')
    expect(outcome.operations).toEqual(['crop', 'downscale', 'metadata'])
    expect(outcome.before).toBe(original.byteLength)
    expect(outcome.after).toBe(realImages.png().byteLength)
    // The new reference describes the bytes that would be stored — size from
    // the bitstream, not from the plan — and a fresh id.
    expect(outcome.ref).toMatchObject({ mimeType: 'image/png', width: 3, height: 2, byteSize: outcome.after, aiGenerated: true })
    expect(outcome.ref.id).not.toBe('a_big')
    expect(outcome.ref.contentHash).toBe(await hashBytes(realImages.png()))
    expect(analysis.summary).toMatchObject({
      before: original.byteLength,
      after: realImages.png().byteLength,
      cropped: 1,
      downscaled: 1,
      merged: 0,
      failed: 0,
    })
    expect(hasChanges(analysis)).toBe(true)
    expect(progress).toHaveBeenCalled()

    // The job carried the plan: the visible part of the file, at the frame's
    // size, from the bytes that were stored.
    expect(processor.jobs).toHaveLength(1)
    expect(processor.jobs[0].natural).toEqual({ width: 4000, height: 3000 })
    const { source } = processor.jobs[0]
    expect(source.width * source.height).toBeLessThan(4000 * 3000)

    // Nothing was written: the store still holds exactly what it did.
    expect((await repository.listAssets(deck.id)).map((asset) => asset.id)).toEqual(['a_big'])
    expect(await repository.loadPresentation(deck.id)).toEqual(deck)
  })

  it('leaves a vector file and an animated file alone, and keeps a file the redraw could not shrink', async () => {
    const repository = freshRepository()
    const still = realImages.gif()
    const header = still.subarray(0, 13 + 3 * 2)
    const image = still.subarray(header.length, still.length - 1)
    const animated = new Uint8Array([...header, ...image, ...image, 0x3b])
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>')
    const tiny = bigFile(3, 40)
    const deck = deckWith(
      createSplit('x', [1, 1, 1], [
        createLeaf(createImage('a_svg')),
        createLeaf(createImage('a_gif')),
        createLeaf(createImage('a_tiny')),
      ]),
      [
        ref('a_svg', svg, { mimeType: 'image/svg+xml', isVector: true, name: 'fig.svg', width: 1, height: 1 }),
        ref('a_gif', animated, { mimeType: 'image/gif', name: 'anim.gif', width: 3, height: 2 }),
        ref('a_tiny', tiny),
      ],
    )
    await seed(repository, deck, { a_svg: svg, a_gif: animated, a_tiny: tiny })
    const processor = fakeProcessor()

    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor })
    const outcomes = Object.fromEntries(analysis.items.map((item) => [item.plan.ref.id, item.outcome]))
    expect(outcomes.a_svg).toEqual({ kind: 'optimal', reason: 'vector' })
    expect(outcomes.a_gif).toEqual({ kind: 'optimal', reason: 'animated' })
    // The redraw came back larger than the 40-byte original: not kept.
    expect(outcomes.a_tiny).toEqual({ kind: 'optimal', reason: 'no-gain' })
    expect(processor.jobs.map((job) => job.mimeType)).toEqual(['image/png'])
    expect(hasChanges(analysis)).toBe(false)
    expect(analysis.summary.optimal).toBe(3)
  })

  it('strips a lossy file\'s metadata without redrawing it when its pixels need no change', async () => {
    const repository = freshRepository()
    // Turned by its tag and carrying a comment; small enough that no frame
    // needs fewer pixels, and inline so nothing can crop it.
    const tagged = jpegWithExifOrientation(6)
    const comment = Array.from('Taken on holiday', (char) => char.charCodeAt(0))
    const photo = new Uint8Array([
      ...tagged.subarray(0, 2),
      0xff, 0xfe, (comment.length + 2) >> 8, (comment.length + 2) & 0xff, ...comment,
      ...tagged.subarray(2),
    ])
    const inline = containerWithDoc({
      type: 'doc',
      content: [{ type: 'paragraph', content: [imageNode('a_jpg', { widthPercent: 50, aspect: 2 / 3 })] }],
    })
    const deck = deckWith(createLeaf(inline), [
      ref('a_jpg', photo, { mimeType: 'image/jpeg', name: 'ferie.jpg', width: 2, height: 3 }),
    ])
    await seed(repository, deck, { a_jpg: photo })
    const processor = fakeProcessor()

    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor })
    const outcome = optimizedOf(analysis, 'a_jpg')
    expect(processor.jobs).toEqual([])
    expect(outcome.operations).toEqual(['metadata'])
    expect(outcome.ref).toMatchObject({ mimeType: 'image/jpeg', name: 'ferie.jpg', width: 2, height: 3 })
    expect(outcome.after).toBeLessThan(outcome.before)
  })

  it('never turns a picture when it only strips its metadata', async () => {
    // The container holds a 3 × 2 picture that the tag turns a quarter turn, so
    // it is *shown* 2 × 3 — which is what the reference records, because that is
    // what the browser's decoder said when the file was uploaded. The metadata
    // pass must hand back a reference that still says 2 × 3: an inline image
    // takes its shape from the reference, and a portrait photograph that
    // suddenly claimed landscape would be laid out in the wrong box.
    const secret = [...'GPS-hemmelighet'].map((character) => character.charCodeAt(0))
    const cases = [
      // A lossy WEBP whose pixels need no change never reaches the canvas.
      { id: 'a_webp', mimeType: 'image/webp', name: 'ferie.webp', bytes: webpWithExifOrientation(6, secret) },
      // A PNG is offered to the canvas, but the redraw comes back bigger, so
      // the metadata pass is what is left — the same fallback.
      { id: 'a_png', mimeType: 'image/png', name: 'skjerm.png', bytes: pngWithExifOrientation(8, secret) },
    ]

    for (const file of cases) {
      const repository = freshRepository()
      const inline = containerWithDoc({
        type: 'doc',
        content: [{ type: 'paragraph', content: [imageNode(file.id, { widthPercent: 50, aspect: 2 / 3 })] }],
      })
      const deck = deckWith(createLeaf(inline), [
        ref(file.id, file.bytes, { mimeType: file.mimeType, name: file.name, width: 2, height: 3 }),
      ])
      await seed(repository, deck, { [file.id]: file.bytes })
      // Nothing the canvas returns is ever smaller than the original here.
      const processor = fakeProcessor(() => pngWith(pngChunk('prVt', new Array(4000).fill(0))))

      const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor })
      const outcome = optimizedOf(analysis, file.id)
      expect(outcome.operations).toEqual(['metadata'])
      // The size the picture is shown at, unchanged.
      expect(outcome.ref).toMatchObject({ width: 2, height: 3 })
      expect(outcome.after).toBeLessThan(outcome.before)

      const written = new Uint8Array(await outcome.blob.arrayBuffer())
      expect(readRasterImage(written)).toMatchObject({ ok: true, value: { width: 2, height: 3 } })

      // And through the document: the inline image keeps its shape.
      const editor = editorFor(repository, deck)
      await applyImageOptimization(analysis, editor.deps)
      expect(inlineImageAttrs(await repository.loadPresentation(deck.id))).toMatchObject({ aspect: 2 / 3 })
    }
  })

  it('names a file it could not process and carries on with the rest', async () => {
    const repository = freshRepository()
    const one = bigFile(1)
    const two = bigFile(2)
    const deck = deckWith(
      createSplit('x', [1, 1], [createLeaf(createImage('a_one')), createLeaf(createImage('a_two'))]),
      [ref('a_one', one), ref('a_two', two)],
    )
    await seed(repository, deck, { a_one: one, a_two: two })
    const processor: RasterProcessor = {
      process: async (job) => {
        if (job.bytes.byteLength === one.byteLength && job.bytes[0] === one[0]) {
          throw new Error('Dekoderen nektet.')
        }
        return fakeProcessor().process(job)
      },
      dispose: () => undefined,
    }

    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor })
    const outcomes = Object.fromEntries(analysis.items.map((item) => [item.plan.ref.id, item.outcome]))
    expect(outcomes.a_one).toEqual({ kind: 'failed', message: 'Dekoderen nektet.' })
    expect(outcomes.a_two.kind).toBe('optimized')
    expect(analysis.summary.failed).toBe(1)
  })

  it('merges files with identical bytes before planning, and records every file\'s hash', async () => {
    const repository = freshRepository()
    const bytes = bigFile(7)
    const deck = deckWith(
      createSplit('x', [1, 1], [createLeaf(createImage('a_first')), createLeaf(createImage('a_copy'))]),
      [ref('a_first', bytes), ref('a_copy', bytes, { name: 'a_first (2).png' })],
    )
    await seed(repository, deck, { a_first: bytes, a_copy: bytes })

    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })
    expect(analysis.duplicates.map((duplicate) => [duplicate.ref.id, duplicate.keptId])).toEqual([
      ['a_copy', 'a_first'],
    ])
    // The merged document shows the kept file in both frames — and so the plan
    // sees a shared file and crops it for neither.
    expect(panelAssetIds(analysis.presentation)).toEqual(['a_first', 'a_first'])
    expect(analysis.presentation.assets.map((asset) => asset.id)).toEqual(['a_first'])
    expect(analysis.presentation.assets[0].contentHash).toBe(await hashBytes(bytes))
    const plan = analysis.items.find((item) => item.plan.ref.id === 'a_first')!.plan
    expect(plan.mode).toBe('shared')
    expect(plan.raster?.crop).toBe(false)
    expect(analysis.summary.merged).toBe(1)
    expect(analysis.summary.after).toBeLessThan(analysis.summary.before)
  })

  it('leaves unused files alone: never read, merged, planned or counted', async () => {
    const repository = freshRepository()
    const bytes = bigFile(9)
    // `a_copy` er en identisk kopi som ingenting viser, og `a_other` en ubrukt fil.
    const deck = deckWith(createLeaf(createImage('a_first')), [
      ref('a_first', bytes),
      ref('a_copy', bytes),
      ref('a_other', bigFile(3, 7000)),
    ])
    await seed(repository, deck, { a_first: bytes, a_copy: bytes, a_other: bigFile(3, 7000) })
    const read: string[] = []
    const watched: SlaidsRepository = new Proxy(repository, {
      get(target, property, receiver) {
        if (property === 'getAsset') {
          return async (id: string) => {
            read.push(id)
            return target.getAsset(id)
          }
        }
        const value: unknown = Reflect.get(target, property, receiver)
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value
      },
    })

    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository: watched, processor: fakeProcessor() })
    expect(analysis.duplicates).toEqual([])
    expect(analysis.items.map((item) => item.plan.ref.id)).toEqual(['a_first'])
    expect(read.filter((id) => id !== 'a_first')).toEqual([])
    expect(analysis.presentation.assets.map((asset) => asset.id)).toEqual(['a_first', 'a_copy', 'a_other'])
    expect(analysis.summary.before).toBe(bytes.byteLength)
  })

  it('never merges on a stale hash: same size and recorded hash, other stored bytes, stay two files', async () => {
    const repository = freshRepository()
    const bytes = bigFile(7)
    const other = bigFile(8)
    const staleHash = await hashBytes(bytes)
    // Both references vouch for `bytes`, on every count the document can check;
    // the store holds `other` behind the second.
    const deck = deckWith(
      createSplit('x', [1, 1], [createLeaf(createImage('a_first')), createLeaf(createImage('a_second'))]),
      [ref('a_first', bytes, { contentHash: staleHash }), ref('a_second', other, { contentHash: staleHash })],
    )
    await seed(repository, deck, { a_first: bytes, a_second: other })

    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })
    expect(analysis.duplicates).toEqual([])
    expect(analysis.summary.merged).toBe(0)
    expect(panelAssetIds(analysis.presentation)).toEqual(['a_first', 'a_second'])
    // The record is corrected from the bytes, never the bytes judged by the record.
    expect(Object.fromEntries(analysis.presentation.assets.map((asset) => [asset.id, asset.contentHash]))).toEqual({
      a_first: staleHash,
      a_second: await hashBytes(other),
    })

    // Applied, each frame still shows a file of its own: nothing was merged away
    // and deleted on the document's word.
    const report = await applyImageOptimization(analysis, editorFor(repository, deck).deps)
    expect(report.failed).toEqual([])
    const shown = panelAssetIds(await repository.loadPresentation(deck.id))
    expect(shown).toEqual([expect.any(String), expect.any(String)])
    expect(shown[0]).not.toBe(shown[1])
    expect((await repository.listAssets(deck.id)).map((asset) => asset.id).sort()).toEqual([...shown].sort())
  })

  it('merges on the stored bytes even when the recorded hashes disagree', async () => {
    const repository = freshRepository()
    const bytes = bigFile(7)
    const deck = deckWith(
      createSplit('x', [1, 1], [createLeaf(createImage('a_first')), createLeaf(createImage('a_copy'))]),
      [ref('a_first', bytes, { contentHash: '0'.repeat(64) }), ref('a_copy', bytes, { contentHash: 'f'.repeat(64) })],
    )
    await seed(repository, deck, { a_first: bytes, a_copy: bytes })

    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })
    expect(analysis.duplicates.map((duplicate) => [duplicate.ref.id, duplicate.keptId])).toEqual([
      ['a_copy', 'a_first'],
    ])
    expect(analysis.presentation.assets.map((asset) => asset.contentHash)).toEqual([await hashBytes(bytes)])
  })
})

/* ------------------------------------------------------------------ *
 * Applying
 * ------------------------------------------------------------------ */

describe('applying', () => {
  it('stores the new file, rewrites the document, saves it, and only then deletes the old file', async () => {
    const repository = freshRepository()
    const original = bigFile(1)
    const deck = deckWith(createLeaf(createImage('a_big')), [ref('a_big', original)])
    await seed(repository, deck, { a_big: original })
    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })
    const newId = optimizedOf(analysis, 'a_big').ref.id
    const editor = editorFor(repository, deck)

    const report = await applyImageOptimization(analysis, editor.deps)

    expect(report).toMatchObject({ replaced: 1, failed: [], saved: true, orphaned: [], forked: 0 })
    expect(report).toMatchObject({ freedBytes: original.byteLength, addedBytes: realImages.png().byteLength })
    expect(report.savedBytes).toBe(original.byteLength - realImages.png().byteLength)
    // The estimate and the result use the same rule.
    expect(analysis.summary.before - analysis.summary.after).toBe(report.savedBytes)

    const stored = await repository.loadPresentation(deck.id)
    expect(panelAssetIds(stored)).toEqual([newId])
    // A permanent crop leaves nothing to offset, so the crop is centred.
    const root = contentAt(stored, 1).root
    expect(root.kind === 'leaf' && root.content && imagePanelOf(root.content)?.focus).toEqual({ x: 0.5, y: 0.5 })
    expect(stored.assets.map((asset) => asset.id)).toEqual([newId])

    const newFile = await repository.getAsset(newId)
    expect(newFile).not.toBeNull()
    expect(await blobToBytes(newFile!.blob)).toEqual(realImages.png())
    expect(await repository.getAsset('a_big')).toBeNull()
  })

  it('keeps the original when the new file cannot be stored, and applies the rest', async () => {
    const repository = freshRepository()
    const one = bigFile(1)
    const two = bigFile(2)
    const deck = deckWith(
      createSplit('x', [1, 1], [createLeaf(createImage('a_one')), createLeaf(createImage('a_two'))]),
      [ref('a_one', one), ref('a_two', two)],
    )
    await seed(repository, deck, { a_one: one, a_two: two })
    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })
    const refusedId = optimizedOf(analysis, 'a_one').ref.id
    const storedId = optimizedOf(analysis, 'a_two').ref.id

    const failing: SlaidsRepository = Object.create(repository, {
      putAsset: {
        value: async (presentationId: string, asset: AssetRef, blob: Blob) => {
          if (asset.id === refusedId) throw new Error('Lageret er fullt.')
          return repository.putAsset(presentationId, asset, blob)
        },
      },
    })
    const editor = editorFor(failing, deck)
    const report = await applyImageOptimization(analysis, editor.deps)

    expect(report.failed).toEqual([
      { ref: expect.objectContaining({ id: 'a_one' }), message: 'Lageret er fullt.' },
    ])
    expect(report.replaced).toBe(1)
    expect(report.saved).toBe(true)

    const stored = await repository.loadPresentation(deck.id)
    expect(panelAssetIds(stored)).toEqual(['a_one', storedId])
    expect(stored.assets.map((asset) => asset.id).sort()).toEqual(['a_one', storedId].sort())
    // The original that failed is exactly where it was; the one that succeeded is gone.
    expect(await repository.getAsset('a_one')).not.toBeNull()
    expect(await repository.getAsset('a_two')).toBeNull()
    expect(await repository.getAsset(refusedId)).toBeNull()
  })

  it('deletes nothing while the rewritten document has not been saved', async () => {
    const repository = freshRepository()
    const original = bigFile(1)
    const deck = deckWith(createLeaf(createImage('a_big')), [ref('a_big', original)])
    await seed(repository, deck, { a_big: original })
    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })
    const newId = optimizedOf(analysis, 'a_big').ref.id
    const editor = editorFor(repository, deck, false)

    const report = await applyImageOptimization(analysis, editor.deps)

    expect(report.saved).toBe(false)
    // Nothing is freed yet; the new file is already stored, so the storage has grown by it.
    expect(report).toMatchObject({ freedBytes: 0, addedBytes: realImages.png().byteLength })
    expect(report.savedBytes).toBe(-realImages.png().byteLength)
    // The editor holds the new document; the store still holds the old one and
    // every file either of them points at.
    expect(panelAssetIds(editor.current())).toEqual([newId])
    expect(panelAssetIds(await repository.loadPresentation(deck.id))).toEqual(['a_big'])
    expect(await repository.getAsset('a_big')).not.toBeNull()
    expect(await repository.getAsset(newId)).not.toBeNull()
  })

  it('deletes the replaced file when a later save lands, not only when the first one does', async () => {
    const repository = freshRepository()
    const original = bigFile(1)
    const deck = deckWith(createLeaf(createImage('a_big')), [ref('a_big', original)])
    await seed(repository, deck, { a_big: original })
    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })
    const newId = optimizedOf(analysis, 'a_big').ref.id
    const editor = editorFor(repository, deck, false)

    const report = await applyImageOptimization(analysis, editor.deps)
    expect(report.saved).toBe(false)
    // Not abandoned — waiting for the write that carries the rewrite.
    expect(report.deferred).toEqual(['a_big'])
    expect(await repository.getAsset('a_big')).not.toBeNull()

    // The trouble passes and autosave's retry gets through, exactly as it would
    // on the user's next keystroke.
    editor.saveWorks(true)
    expect(await editor.retrySave()).toBe(true)

    expect(panelAssetIds(await repository.loadPresentation(deck.id))).toEqual([newId])
    // The file the rewrite replaced does not outlive it.
    expect(await repository.getAsset('a_big')).toBeNull()
    expect(await repository.getAsset(newId)).not.toBeNull()
    expect((await repository.listAssets(deck.id)).map((asset) => asset.id)).toEqual([newId])
    expect(editor.pending()).toBe(0)
  })

  it('leaves the replaced file alone when the stored document still shows it', async () => {
    const repository = freshRepository()
    const original = bigFile(1)
    const deck = deckWith(createLeaf(createImage('a_big')), [ref('a_big', original)])
    await seed(repository, deck, { a_big: original })
    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })
    const editor = editorFor(repository, deck, false)
    await applyImageOptimization(analysis, editor.deps)

    // The editor was left with the write still pending, so the store never got
    // the rewrite. Running the deferred work anyway must not touch a file the
    // stored document is still showing.
    await reclaimReplacedAssets({ reader: repository, repository }, deck.id, ['a_big'])

    expect(panelAssetIds(await repository.loadPresentation(deck.id))).toEqual(['a_big'])
    expect(await repository.getAsset('a_big')).not.toBeNull()
  })

  it('never lets a second tab write a deleted file back into the stored document', async () => {
    // Two tabs, one database — two repositories, as two tabs really are.
    const database = freshDatabase()
    const tabA = new DexieSlaidsRepository(database)
    const tabB = new DexieSlaidsRepository(database)

    const original = bigFile(1)
    const deck = deckWith(createLeaf(createImage('a_big')), [ref('a_big', original)])
    await seed(tabA, deck, { a_big: original })
    // Both tabs have the deck open, both showing the same file.
    const openedByA = await tabA.loadPresentation(deck.id)
    const openedByB = await tabB.loadPresentation(deck.id)

    const analysis = await analyzeImages(
      openedByA,
      { kind: 'all' },
      { repository: tabA, processor: fakeProcessor() },
    )
    const newId = optimizedOf(analysis, 'a_big').ref.id

    // B tries to autosave its copy in the window between A storing the new
    // document and A deleting the file that document no longer shows — the one
    // moment where a check made a step earlier could have gone stale.
    let inTheWindow: Promise<string> | null = null
    const report = await applyImageOptimization(analysis, {
      ...editorFor(tabA, openedByA).deps,
      onProgress: (progress) => {
        if (progress.phase !== 'cleaning' || inTheWindow) return
        inTheWindow = tabB.savePresentation(openedByB).then(
          () => 'lagret',
          (error: unknown) => (error instanceof RepositoryConflictError ? 'avvist' : 'feilet'),
        )
      },
    })
    expect(report.saved).toBe(true)
    expect(await inTheWindow!).toBe('avvist')

    // And afterwards, when the file is already gone.
    await expect(tabB.savePresentation(openedByB)).rejects.toBeInstanceOf(RepositoryConflictError)

    // Whatever the order, the stored document never names a file that is gone.
    const stored = await tabA.loadPresentation(deck.id)
    expect(panelAssetIds(stored)).toEqual([newId])
    expect(await tabA.getAsset('a_big')).toBeNull()
    for (const asset of stored.assets) expect(await tabA.getAsset(asset.id)).not.toBeNull()

    // B is told to read again, and once it has, it can save like anyone else.
    const reopened = await tabB.loadPresentation(deck.id)
    await tabB.savePresentation({ ...reopened, title: 'Etterpå' })
    expect((await tabA.loadPresentation(deck.id)).title).toBe('Etterpå')
  })

  it('checks the stored document through a reader of its own, so a change saved elsewhere in between is never overwritten', async () => {
    const database = freshDatabase()
    const editorRepository = new DexieSlaidsRepository(database)
    const elsewhere = new DexieSlaidsRepository(database)
    const original = bigFile(1)
    const deck = deckWith(createLeaf(createImage('a_big')), [ref('a_big', original)])
    await seed(editorRepository, deck, { a_big: original })
    const analysis = await analyzeImages(
      deck,
      { kind: 'all' },
      { repository: editorRepository, processor: fakeProcessor() },
    )
    const editor = editorFor(editorRepository, deck)
    const report = await applyImageOptimization(analysis, {
      ...editor.deps,
      reader: new DexieSlaidsRepository(database),
      save: async () => {
        const saved = await editor.deps.save()
        // Another tab saves a change after the rewrite lands, before the check.
        const theirs = await elsewhere.loadPresentation(deck.id)
        await elsewhere.savePresentation({ ...theirs, title: 'Endret i en annen fane' })
        return saved
      },
    })
    expect(report).toMatchObject({ saved: true, orphaned: [] })
    expect(await editorRepository.getAsset('a_big')).toBeNull()

    // The cleanup that follows in the same dialog deletes nothing, and reads nothing …
    await deleteUnusedFiles({
      presentationId: deck.id,
      assetIds: ['a_unused'],
      save: async () => true,
      adopt: () => {
        throw new Error('nothing was deleted, so nothing is taken in')
      },
      run: async ({ presentationId, assetIds }) => ({
        presentationId,
        deleted: [],
        keptInUse: assetIds,
        notFound: [],
        freedBytes: 0,
      }),
      repository: editorRepository,
    })
    // … so the editor's next save is refused instead of overwriting the other tab.
    await expect(
      editorRepository.savePresentation({ ...editor.current(), title: 'Fra editoren' }),
    ).rejects.toBeInstanceOf(RepositoryConflictError)
    expect((await elsewhere.loadPresentation(deck.id)).title).toBe('Endret i en annen fane')
  })

  it('in Supabase too: the check reads through a client of its own and leaves the editor\'s version alone', async () => {
    const deck = deckWith(createLeaf(createImage('a_new')), [ref('a_new', bigFile(2))])
    const rows = createVersionedPresentations([deck])
    const editorRepository = rows.repository()
    // The rewrite lands …
    const opened = await editorRepository.loadPresentation(deck.id)
    await editorRepository.savePresentation(opened)
    // … another session saves a change …
    const elsewhere = rows.repository()
    const theirs = await elsewhere.loadPresentation(deck.id)
    await elsewhere.savePresentation({ ...theirs, title: 'Endret et annet sted' })
    // … and only then are the replaced files checked.
    await reclaimReplacedAssets({ reader: rows.repository(), repository: editorRepository }, deck.id, ['a_big'])

    await expect(
      editorRepository.savePresentation({ ...opened, title: 'Fra editoren' }),
    ).rejects.toBeInstanceOf(RepositoryConflictError)
    expect(rows.stored(deck.id).title).toBe('Endret et annet sted')
  })

  it('leaves a failed removal with the editor\'s own repository, whose ordinary retry clears it without lifting the write guard', async () => {
    const deck = deckWith(createLeaf(createImage('a_new')), [ref('a_new', bigFile(2))])
    const objectPath = `${TEST_OWNER_ID}/${deck.id}/a_big`
    let storageWorks = false
    const removed: string[][] = []
    const rows = createVersionedPresentations([deck], {
      assets: [{ id: 'a_big', presentation_id: deck.id, object_path: objectPath }],
      storage: {
        remove: (paths) => {
          removed.push(paths)
          return storageWorks ? { data: [] } : { error: { message: 'Storage svarte ikke.' } }
        },
      },
    })
    const editorRepository = rows.repository()
    const opened = await editorRepository.loadPresentation(deck.id)
    await editorRepository.savePresentation(opened)

    // The row goes, the bytes stay for now: the file is reported as left behind …
    expect(
      await reclaimReplacedAssets({ reader: rows.repository(), repository: editorRepository }, deck.id, ['a_big']),
    ).toEqual(['a_big'])
    expect(rows.tables[ASSETS_TABLE]).toEqual([])

    // … and another session saves a change before the store is well again.
    const elsewhere = rows.repository()
    const theirs = await elsewhere.loadPresentation(deck.id)
    await elsewhere.savePresentation({ ...theirs, title: 'Endret et annet sted' })

    // The editor's ordinary cleanup still knows the path and takes the bytes …
    storageWorks = true
    expect(await editorRepository.deleteOrphanAssets()).toBeGreaterThanOrEqual(1)
    expect(removed).toEqual([[objectPath], [objectPath]])
    // … without having read anything that would let its next save overwrite.
    await expect(
      editorRepository.savePresentation({ ...opened, title: 'Fra editoren' }),
    ).rejects.toBeInstanceOf(RepositoryConflictError)
    expect(rows.stored(deck.id).title).toBe('Endret et annet sted')
  })

  it('keeps the files it cannot account for when the document cannot be read', async () => {
    const repository = freshRepository()
    const original = bigFile(1)
    const deck = deckWith(createLeaf(createImage('a_big')), [ref('a_big', original)])
    await seed(repository, deck, { a_big: original })
    const unreadable: SlaidsRepository = Object.create(repository, {
      loadPresentation: {
        value: async () => {
          throw new Error('Ingen kontakt med lagringen.')
        },
      },
    })

    // Not knowing what the document says is a reason to keep a file, never to
    // delete one.
    expect(await reclaimReplacedAssets({ reader: unreadable, repository }, deck.id, ['a_big'])).toEqual(['a_big'])
    expect(await repository.getAsset('a_big')).not.toBeNull()
  })

  it('forks a shared file for one panel and leaves the original in place for the other', async () => {
    const repository = freshRepository()
    const original = bigFile(1)
    const deck = deckWith(
      createSplit('x', [1, 1], [createLeaf(createImage('a_shared')), createLeaf(createImage('a_shared'))]),
      [ref('a_shared', original)],
    )
    await seed(repository, deck, { a_shared: original })
    const slide = contentAt(deck, 1)
    const left = (slide.root as { children: LayoutNode[] }).children[0]

    const analysis = await analyzeImages(
      deck,
      { kind: 'panel', slideId: slide.id, nodeId: left.id },
      { repository, processor: fakeProcessor() },
    )
    const forkId = optimizedOf(analysis, 'a_shared').ref.id
    const report = await applyImageOptimization(analysis, editorFor(repository, deck).deps)

    expect(report).toMatchObject({ replaced: 1, saved: true })
    // Originalen står fortsatt i den andre sonen, så den er ikke byttet ut.
    expect(report.replacements.size).toBe(0)
    const stored = await repository.loadPresentation(deck.id)
    expect(panelAssetIds(stored)).toEqual([forkId, 'a_shared'])
    expect(stored.assets.map((asset) => asset.id).sort()).toEqual([forkId, 'a_shared'].sort())
    expect(await repository.getAsset('a_shared')).not.toBeNull()
    expect(await repository.getAsset(forkId)).not.toBeNull()
  })

  it('never crops a file held whole outside the document: the whole deck replaces it whole', async () => {
    // Logoen i temaet som kan settes tilbake, er tatt bort fra temaet, men den
    // samme filen står fortsatt i en sone som ellers ville blitt beskåret.
    const repository = freshRepository()
    const original = bigFile(3)
    const deck = deckWith(createLeaf(createImage('a_logo')), [ref('a_logo', original)])
    await seed(repository, deck, { a_logo: original })

    const analysis = await analyzeImages(
      deck,
      { kind: 'all' },
      { repository, processor: fakeProcessor(), retained: new Set(['a_logo']) },
    )
    const item = analysis.items.find((entry) => entry.plan.ref.id === 'a_logo')!
    expect(item.plan).toMatchObject({ mode: 'shared', only: null })
    expect(item.plan.raster?.crop).toBe(false)

    const report = await applyImageOptimization(analysis, editorFor(repository, deck).deps)
    const newId = optimizedOf(analysis, 'a_logo').ref.id
    // Hele bildet er byttet ut med et helt bilde, så punktet kan følge det.
    expect(report.replacements).toEqual(new Map([['a_logo', newId]]))
  })

  it('forks a cropped panel off a file held whole outside the document, and keeps the original', async () => {
    const repository = freshRepository()
    const original = bigFile(4)
    const deck = deckWith(createLeaf(createImage('a_logo')), [ref('a_logo', original)])
    await seed(repository, deck, { a_logo: original })
    const slide = contentAt(deck, 1)

    const analysis = await analyzeImages(
      deck,
      { kind: 'panel', slideId: slide.id, nodeId: slide.root.id },
      { repository, processor: fakeProcessor(), retained: new Set(['a_logo']) },
    )
    const forkId = optimizedOf(analysis, 'a_logo').ref.id
    expect(analysis.items[0].plan).toMatchObject({ mode: 'fork' })
    const report = await applyImageOptimization(analysis, editorFor(repository, deck).deps)

    expect(report.replacements.size).toBe(0)
    // The original stays for the restore point: the storage grows by the copy,
    // and the estimate said so before it was applied.
    const forkSize = realImages.png().byteLength
    expect(report).toMatchObject({ forked: 1, addedBytes: forkSize, freedBytes: 0, savedBytes: -forkSize })
    expect(analysis.summary.after - analysis.summary.before).toBe(forkSize)
    const stored = await repository.loadPresentation(deck.id)
    expect(panelAssetIds(stored)).toEqual([forkId])
    expect(stored.assets.map((asset) => asset.id).sort()).toEqual([forkId, 'a_logo'].sort())
    expect(await repository.getAsset('a_logo')).not.toBeNull()
  })

  it('counts nothing as freed when the old file cannot be deleted from the store', async () => {
    const repository = freshRepository()
    const original = bigFile(1)
    const deck = deckWith(createLeaf(createImage('a_big')), [ref('a_big', original)])
    await seed(repository, deck, { a_big: original })
    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })
    // The store refuses to let go of the old file.
    const stubborn: SlaidsRepository = new Proxy(repository, {
      get(target, key, receiver) {
        if (key === 'deleteAsset') return async () => false
        const value = Reflect.get(target, key, receiver)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const editor = editorFor(repository, deck)
    const report = await applyImageOptimization(analysis, { ...editor.deps, repository: stubborn })

    expect(report.orphaned).toEqual(['a_big'])
    expect(report).toMatchObject({ freedBytes: 0, addedBytes: realImages.png().byteLength })
    expect(report.savedBytes).toBe(-realImages.png().byteLength)
    // The estimate assumed the old file would go; the result only counts what went.
    expect(analysis.summary.before - analysis.summary.after).toBe(original.byteLength - realImages.png().byteLength)
  })

  it('replaces a shared file everywhere at once, sized by its largest use', async () => {
    const repository = freshRepository()
    const original = bigFile(1)
    const deck = deckWith(
      createSplit('x', [1, 1], [createLeaf(createImage('a_shared')), createLeaf(createImage('a_shared'))]),
      [ref('a_shared', original)],
    )
    await seed(repository, deck, { a_shared: original })
    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })
    const newId = optimizedOf(analysis, 'a_shared').ref.id
    expect(optimizedOf(analysis, 'a_shared').operations).toEqual(['downscale', 'metadata'])

    const report = await applyImageOptimization(analysis, editorFor(repository, deck).deps)
    // Den som har tatt vare på en id fra før (temaets gjenopprettingspunkt), får vite hvor filen står nå.
    expect(report.replacements).toEqual(new Map([['a_shared', newId]]))
    const stored = await repository.loadPresentation(deck.id)
    expect(panelAssetIds(stored)).toEqual([newId, newId])
    expect(stored.assets.map((asset) => asset.id)).toEqual([newId])
    expect(await repository.getAsset('a_shared')).toBeNull()
  })

  it('merges duplicates: one file kept, the copy\'s bytes gone once the document is saved', async () => {
    const repository = freshRepository()
    const bytes = bigFile(7, 60)
    const deck = deckWith(
      createSplit('x', [1, 1], [createLeaf(createImage('a_first')), createLeaf(createImage('a_copy'))]),
      [ref('a_first', bytes, { width: 3, height: 2 }), ref('a_copy', bytes, { width: 3, height: 2 })],
    )
    await seed(repository, deck, { a_first: bytes, a_copy: bytes })
    // Too small to be worth redrawing: the only change is the merge.
    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })
    expect(hasChanges(analysis)).toBe(true)

    const report = await applyImageOptimization(analysis, editorFor(repository, deck).deps)
    expect(report).toMatchObject({ replaced: 1, saved: true, savedBytes: bytes.byteLength })
    expect(report.replacements).toEqual(new Map([['a_copy', 'a_first']]))
    const stored = await repository.loadPresentation(deck.id)
    expect(panelAssetIds(stored)).toEqual(['a_first', 'a_first'])
    expect(stored.assets.map((asset) => asset.id)).toEqual(['a_first'])
    expect(await repository.getAsset('a_copy')).toBeNull()
    expect(await repository.getAsset('a_first')).not.toBeNull()
  })

  it('refuses to apply an analysis to a document that has moved on', async () => {
    const repository = freshRepository()
    const original = bigFile(1)
    const deck = deckWith(createLeaf(createImage('a_big')), [ref('a_big', original)])
    await seed(repository, deck, { a_big: original })
    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })

    const edited = { ...deck, title: 'Endret i mellomtiden' }
    const editor = editorFor(repository, edited)
    await expect(applyImageOptimization(analysis, editor.deps)).rejects.toBeInstanceOf(StaleAnalysisError)
    // And nothing happened: no new file, no deletion.
    expect((await repository.listAssets(deck.id)).map((asset) => asset.id)).toEqual(['a_big'])
  })

  it('applies nothing when there is nothing to apply', async () => {
    const repository = freshRepository()
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>')
    const deck = deckWith(createLeaf(createImage('a_svg')), [
      ref('a_svg', svg, { mimeType: 'image/svg+xml', isVector: true, width: 1, height: 1 }),
    ])
    await seed(repository, deck, { a_svg: svg })
    const analysis = await analyzeImages(deck, { kind: 'all' }, { repository, processor: fakeProcessor() })
    const commit = vi.fn()
    const report = await applyImageOptimization(analysis, {
      repository,
      reader: repository,
      current: () => deck,
      commit,
      save: async () => true,
    })
    expect(report).toEqual({
      replaced: 0,
      failed: [],
      saved: false,
      orphaned: [],
      deferred: [],
      savedBytes: 0,
      addedBytes: 0,
      freedBytes: 0,
      forked: 0,
      replacements: new Map(),
    })
    expect(commit).not.toHaveBeenCalled()
  })
})
