/**
 * Optimising the pictures in a presentation, from analysis to stored files.
 *
 * Two halves, and the seam between them is the user's decision:
 *
 *  1. **`analyzeImages`** reads every file the scope covers, works out what
 *     each one would become — merged into an identical twin, cropped to what
 *     its frame shows, downscaled to what its uses need, re-encoded into a
 *     tighter container, stripped of its metadata — and *produces the result*,
 *     in memory. It writes nothing: not a file, not the document. What it
 *     hands back is exact — the bytes that would be stored and their size —
 *     because an estimate of a photograph's compressed size is a guess and the
 *     dialog should not present a guess as a saving.
 *  2. **`applyImageOptimization`** takes that analysis and makes it so, in an
 *     order that can be interrupted at any point without harm: the new files
 *     are stored first, under new ids; then the document is rewritten to point
 *     at them and committed; then, only once that document has been *saved*,
 *     the files nothing points at any more are deleted. A failure before the
 *     save leaves the stored document and its files exactly as they were. A
 *     failure after it leaves at worst a file nothing references, never a
 *     reference to a file that is gone.
 *
 * A save that fails is a delay, not an ending: autosave keeps retrying it, and
 * the deletion goes with whichever attempt lands (`onceSaved`). Otherwise a
 * moment's trouble with the network would strand the replaced files for good —
 * the stored document would name the new files a second later, and nothing
 * would ever come back for the old ones.
 *
 * One file failing — a decoder that refuses it, a store that will not take the
 * result — fails that file alone. Every other file in the run is still
 * optimised, and the failure is reported by name.
 *
 * The pixel work happens in `imagePipeline.ts`, in a worker when the browser
 * has one, so a run over a deck of large photographs never freezes the editor.
 * The tests inject a `RasterProcessor` of their own instead, which is what keeps
 * this file testable in a runtime with no canvas.
 */

import { acceptAsset } from '../domain/assetIngress'
import { hashBytes } from '../domain/assetHash'
import { mergeDuplicateAssets, replaceAssetUses, replacedAssetId, usedAssetIds } from '../domain/commands'
import { newAssetId } from '../domain/ids'
import { rasterFacts, stripRasterMetadata } from '../domain/imageMetadata'
import {
  identityPlan,
  isWorthKeeping,
  planOptimization,
  renameForMimeType,
  type AssetPlan,
  type OptimizationScope,
  type RasterPlan,
} from '../domain/imageOptimization'
import { presentationRevision } from '../domain/revision'
import type { AssetRef, Presentation } from '../domain/types'
import { bytesEqual } from '../persistence/assetDedupe'
import { blobToBytes, bytesToBlob } from '../persistence/blob'
import type { SlaidsRepository, StoredAsset } from '../persistence/repository'
import { loadAppModule, moduleLoadError } from './appVersion'
import { forgetCachedAsset, primeAssetCache } from './assets'
import type { RasterJob, RasterResult } from './imagePipeline'

/* ------------------------------------------------------------------ *
 * The processor
 * ------------------------------------------------------------------ */

/** Whatever turns a job into pixels: the worker, the main thread, or a test's stand-in. */
export interface RasterProcessor {
  process(job: RasterJob): Promise<RasterResult>
  /** Let go of whatever the processor holds — a worker, most likely. */
  dispose(): void
}

/**
 * The browser's processor: a worker when one can be started, the main thread
 * otherwise. Falling back is what keeps the feature working in a browser that
 * has canvases but no module workers; freezing for a moment beats refusing.
 */
export function createRasterProcessor(): RasterProcessor {
  if (typeof Worker !== 'undefined') {
    try {
      return workerProcessor(
        new Worker(new URL('./imageWorker.ts', import.meta.url), { type: 'module' }),
      )
    } catch {
      // No module workers here; the same code runs in the page instead.
    }
  }
  return inlineProcessor()
}

function inlineProcessor(): RasterProcessor {
  return {
    process: async (job) => (await loadAppModule(() => import('./imagePipeline'))).processRaster(job),
    dispose: () => undefined,
  }
}

function workerProcessor(worker: Worker): RasterProcessor {
  let next = 1
  const pending = new Map<
    number,
    { resolve: (result: RasterResult) => void; reject: (error: Error) => void }
  >()
  worker.onmessage = (event: MessageEvent) => {
    const message = event.data as
      | { id: number; ok: true; result: RasterResult }
      | { id: number; ok: false; message: string }
    const waiting = pending.get(message.id)
    if (!waiting) return
    pending.delete(message.id)
    if (message.ok) waiting.resolve(message.result)
    else waiting.reject(new Error(message.message))
  }
  /**
   * Satt når arbeideren ikke kunne startes. Den er da borte for godt, og en
   * jobb sendt dit ville aldri fått svar; den avvises med samme feil i stedet.
   * Typisk etter en ny utrulling, når fanens gamle arbeiderfil ikke finnes
   * lenger (sak #261).
   */
  let failedToStart: Promise<Error> | null = null
  const rejectAll = (error: Error): void => {
    for (const waiting of pending.values()) waiting.reject(error)
    pending.clear()
  }
  worker.onerror = (event) => {
    // En feil inne i arbeideren har en melding; en fil som ikke kunne hentes, har ingen.
    if (event.message) {
      rejectAll(new Error(event.message))
      return
    }
    failedToStart ??= moduleLoadError()
    void failedToStart.then(rejectAll)
  }
  return {
    process: (job) =>
      new Promise((resolve, reject) => {
        if (failedToStart) {
          void failedToStart.then(reject)
          return
        }
        const id = next++
        pending.set(id, { resolve, reject })
        // The file's bytes move to the worker rather than being copied; the
        // caller has no further use for this copy of them.
        worker.postMessage({ id, job }, [job.bytes.buffer as ArrayBuffer])
      }),
    dispose: () => {
      worker.terminate()
      const error = new Error('Bildebehandlingen ble avbrutt.')
      for (const waiting of pending.values()) waiting.reject(error)
      pending.clear()
    },
  }
}

/* ------------------------------------------------------------------ *
 * Analysis
 * ------------------------------------------------------------------ */

/** What was done to a file — the list the dialog shows. */
export type Operation = 'crop' | 'downscale' | 'recompress' | 'metadata'

export type ItemOutcome =
  /** A new file, ready to be stored, and what it saves. */
  | {
      kind: 'optimized'
      ref: AssetRef
      blob: Blob
      operations: Operation[]
      before: number
      after: number
    }
  /** Nothing to gain: the file is already what its uses need. */
  | { kind: 'optimal'; reason: 'vector' | 'animated' | 'no-gain' }
  /** This one file could not be processed. The rest of the run is unaffected. */
  | { kind: 'failed'; message: string }

export interface AnalysisItem {
  plan: AssetPlan
  outcome: ItemOutcome
}

export interface MergedDuplicate {
  /** The copy that goes. */
  ref: AssetRef
  /** The identical file that is kept. */
  keptId: string
}

export interface AnalysisSummary {
  /** Bytes of every file the scope covers, before and after. For the whole deck: the files in use. */
  before: number
  after: number
  cropped: number
  downscaled: number
  recompressed: number
  metadataStripped: number
  merged: number
  optimal: number
  failed: number
}

export interface ImageAnalysis {
  scope: OptimizationScope
  /** The document the analysis was made against — the one `apply` must find. */
  source: Presentation
  /** The document with duplicates merged and hashes recorded. In memory only. */
  presentation: Presentation
  duplicates: MergedDuplicate[]
  items: AnalysisItem[]
  summary: AnalysisSummary
  /** Filer som holdes hele utenfor dokumentet, slik de heter etter sammenslåingen. */
  retained: ReadonlySet<string>
}

export interface ProgressReport {
  phase: 'reading' | 'processing' | 'storing' | 'saving' | 'cleaning'
  done: number
  total: number
  /** The file being worked on, for the dialog to name. */
  name?: string
}

export interface AnalysisDependencies {
  repository: SlaidsRepository
  processor: RasterProcessor
  onProgress?: (progress: ProgressReport) => void
  signal?: AbortSignal
  /**
   * Filer noen utenfor dokumentet trenger hele – logoen i et tema som kan
   * settes tilbake. De beskjæres ikke, og en sone som beskjæres, får sin egen
   * kopi mens originalen blir liggende. Se `EditorState.retainedAssets`.
   */
  retained?: ReadonlySet<string>
}

/**
 * Work out — and produce, in memory — everything the scope would become.
 *
 * Deduplication runs first and only over the whole deck: two files are the same
 * file when their bytes hash the same, whatever they were called, and merging
 * them before planning is what lets the plan see the merged file's *every* use
 * — a crop that was safe for a file shown once is not safe once its twin's
 * frame counts too.
 */
export async function analyzeImages(
  presentation: Presentation,
  scope: OptimizationScope,
  deps: AnalysisDependencies,
): Promise<ImageAnalysis> {
  const { repository, processor, signal } = deps
  const progress = deps.onProgress ?? (() => undefined)
  const stored = new Map<string, StoredAsset>()
  const read = async (ref: AssetRef): Promise<StoredAsset | null> => {
    const cached = stored.get(ref.id)
    if (cached) return cached
    const asset = await repository.getAsset(ref.id)
    if (asset) stored.set(ref.id, asset)
    return asset
  }

  // Step one: the files, and their identities.
  let working = presentation
  const duplicates: MergedDuplicate[] = []
  if (scope.kind === 'all') {
    const hashed = await hashAssets(presentation, read, (done, total, name) =>
      progress({ phase: 'reading', done, total, name }),
    )
    working = hashed.presentation
    const merged = mergeDuplicateAssets(working, hashed.replacements)
    if (merged.ok) {
      working = merged.value
      for (const [fromId, keptId] of hashed.replacements) {
        const ref = presentation.assets.find((asset) => asset.id === fromId)
        if (ref) duplicates.push({ ref, keptId })
      }
    }
  }

  // Step two: what each remaining file would become.
  const merges = new Map(duplicates.map((duplicate) => [duplicate.ref.id, duplicate.keptId]))
  const retained = new Set([...(deps.retained ?? [])].map((id) => replacedAssetId(id, merges)))
  const plans = planOptimization(working, scope, retained)
  const items: AnalysisItem[] = []
  for (const [index, plan] of plans.entries()) {
    throwIfAborted(signal)
    progress({ phase: 'processing', done: index, total: plans.length, name: plan.ref.name })
    items.push({ plan, outcome: await analyzeAsset(plan, read, processor) })
  }
  progress({ phase: 'processing', done: plans.length, total: plans.length })

  return {
    scope,
    source: presentation,
    presentation: working,
    duplicates,
    items,
    summary: summarize(presentation, scope, duplicates, items),
    retained,
  }
}

/**
 * Which files are copies of which, and every candidate's hash recorded on its
 * reference.
 *
 * Only a file that *could* be a copy is read: a copy is exactly as long as its
 * original and served under the same type, so a file alone in its size-and-type
 * class is nobody's twin and costs no download.
 *
 * Among the candidates, identity is decided by the stored bytes and nothing
 * else. The hash on a reference is not consulted: the reference lives in the
 * document and the bytes in the store, and a blob replaced under an unchanged
 * reference would otherwise merge two different pictures into one and delete
 * the other — see `persistence/assetDedupe.ts`. Every candidate is hashed from
 * what the store actually holds, a pair is recorded as copies only when their
 * bytes compare equal, and the hash written back to the reference is the one
 * just computed, which also repairs a stale one.
 *
 * Bare filer som er i bruk, er med. En ubrukt fil optimaliseres ikke og slås
 * ikke sammen med noe: å fjerne den er opprydningens sak (`delete_unused_assets`),
 * som brukeren velger for seg, og en ubrukt kopi som ble slått sammen her,
 * ville vært en ubrukt fil slettet uten at noen ba om det.
 */
async function hashAssets(
  presentation: Presentation,
  read: (ref: AssetRef) => Promise<StoredAsset | null>,
  report: (done: number, total: number, name: string) => void,
): Promise<{ presentation: Presentation; replacements: Map<string, string> }> {
  const used = usedAssetIds(presentation)
  const classOf = (ref: AssetRef): string => `${ref.mimeType}:${ref.byteSize}`
  const classSizes = new Map<string, number>()
  for (const ref of presentation.assets) {
    if (!used.has(ref.id)) continue
    classSizes.set(classOf(ref), (classSizes.get(classOf(ref)) ?? 0) + 1)
  }

  const firstByHash = new Map<string, { id: string; bytes: Uint8Array }>()
  const replacements = new Map<string, string>()
  const assets: AssetRef[] = []
  for (const [index, ref] of presentation.assets.entries()) {
    if (!used.has(ref.id) || (classSizes.get(classOf(ref)) ?? 0) < 2) {
      assets.push(ref)
      continue
    }
    report(index, presentation.assets.length, ref.name)
    const asset = await read(ref)
    if (!asset) {
      // A file the store no longer has cannot be a copy of anything, and its
      // reference is kept as it was: dropping it is not this run's business.
      assets.push(ref)
      continue
    }
    const bytes = await blobToBytes(asset.blob)
    const hash = await hashBytes(bytes)
    const kept = firstByHash.get(hash)
    if (kept && bytesEqual(kept.bytes, bytes)) replacements.set(ref.id, kept.id)
    else if (!kept) firstByHash.set(hash, { id: ref.id, bytes })
    assets.push(ref.contentHash === hash ? ref : { ...ref, contentHash: hash })
  }
  return { presentation: { ...presentation, assets }, replacements }
}

/** One file, taken through the pipeline and judged. Never throws. */
async function analyzeAsset(
  plan: AssetPlan,
  read: (ref: AssetRef) => Promise<StoredAsset | null>,
  processor: RasterProcessor,
): Promise<ItemOutcome> {
  if (!plan.raster) return { kind: 'optimal', reason: 'vector' }
  const { ref } = plan
  try {
    const asset = await read(ref)
    if (!asset) return { kind: 'failed', message: 'Filen finnes ikke i lagringen.' }
    const bytes = await blobToBytes(asset.blob)
    const original = bytes.byteLength
    const facts = rasterFacts(bytes, ref.mimeType)
    if (facts.animated) return { kind: 'optimal', reason: 'animated' }

    const pixelsChange = plan.raster.crop || plan.raster.downscale
    // A file that came through a lossy codec is only redrawn when its pixels
    // change anyway: re-encoding the same pixels lossily would cost a
    // generation of artefacts for bytes, and losslessly would gain none.
    if (pixelsChange || !facts.lossy) {
      const redrawn = await redraw(ref, bytes, plan.raster, facts.lossy, processor)
      if (redrawn && isWorthKeeping(original, redrawn.bytes.byteLength, pixelsChange)) {
        // «Compressed differently» is what the dialog says when the container
        // changed, when lossy pixels went through a lossy codec again, or when
        // the same pixels were re-encoded for the bytes alone.
        const recompressed = redrawn.mimeType !== ref.mimeType || facts.lossy || !pixelsChange
        return optimized(ref, redrawn, plan.raster, original, recompressed)
      }
      // A crop or a downscale that came back no smaller is a result nobody
      // asked for; the metadata alone may still be worth dropping.
    }

    const stripped = stripRasterMetadata(bytes, ref.mimeType)
    if (stripped) {
      const accepted = acceptAsset(stripped, { raster: 'bitstream' })
      if (accepted.ok) {
        return optimized(
          ref,
          { bytes: accepted.value.bytes, mimeType: accepted.value.mimeType, ...accepted.value.size },
          identityPlan(ref),
          original,
          false,
        )
      }
    }
    return { kind: 'optimal', reason: 'no-gain' }
  } catch (error) {
    return {
      kind: 'failed',
      message: error instanceof Error ? error.message : 'Bildet kunne ikke behandles.',
    }
  }
}

interface Redrawn {
  bytes: Uint8Array
  mimeType: string
  width: number
  height: number
}

/**
 * The file through the pipeline, and the result validated at the same door
 * every stored file passes: a complete bitstream, with its size read out of
 * it rather than out of the plan. `null` when the browser could not encode
 * anything usable.
 */
async function redraw(
  ref: AssetRef,
  bytes: Uint8Array,
  raster: RasterPlan,
  lossySource: boolean,
  processor: RasterProcessor,
): Promise<Redrawn | null> {
  const result = await processor.process({
    // A copy: the processor may transfer the buffer away, and the original
    // bytes are still needed for the metadata fallback.
    bytes: bytes.slice(),
    mimeType: ref.mimeType,
    natural: { width: ref.width, height: ref.height },
    source: raster.source,
    target: raster.target,
    lossySource,
  })
  const accepted = acceptAsset(result.bytes, { raster: 'bitstream' })
  if (!accepted.ok) return null
  return {
    bytes: accepted.value.bytes,
    mimeType: accepted.value.mimeType,
    ...accepted.value.size,
  }
}

async function optimized(
  ref: AssetRef,
  result: Redrawn,
  raster: RasterPlan,
  before: number,
  recompressed: boolean,
): Promise<ItemOutcome> {
  const operations: Operation[] = []
  if (raster.crop) operations.push('crop')
  if (raster.downscale) operations.push('downscale')
  if (recompressed) operations.push('recompress')
  operations.push('metadata')
  const next: AssetRef = {
    id: newAssetId(),
    name: renameForMimeType(ref.name, result.mimeType),
    mimeType: result.mimeType,
    byteSize: result.bytes.byteLength,
    width: result.width,
    height: result.height,
    isVector: false,
    contentHash: await hashBytes(result.bytes),
  }
  return {
    kind: 'optimized',
    ref: next,
    blob: bytesToBlob(result.bytes, result.mimeType),
    operations,
    before,
    after: result.bytes.byteLength,
  }
}

function summarize(
  presentation: Presentation,
  scope: OptimizationScope,
  duplicates: MergedDuplicate[],
  items: AnalysisItem[],
): AnalysisSummary {
  // Hele dekket betyr filene som er i bruk. De ubrukte optimaliseres ikke, og
  // telles derfor ikke med i det optimaliseringen kan spare.
  const used = usedAssetIds(presentation)
  const covered =
    scope.kind === 'all'
      ? presentation.assets.filter((ref) => used.has(ref.id))
      : items.map((item) => item.plan.ref)
  const before = covered.reduce((sum, ref) => sum + ref.byteSize, 0)
  let saved = duplicates.reduce((sum, duplicate) => sum + duplicate.ref.byteSize, 0)
  const summary: AnalysisSummary = {
    before,
    after: before,
    cropped: 0,
    downscaled: 0,
    recompressed: 0,
    metadataStripped: 0,
    merged: duplicates.length,
    optimal: 0,
    failed: 0,
  }
  for (const { plan, outcome } of items) {
    if (outcome.kind === 'optimal') summary.optimal += 1
    else if (outcome.kind === 'failed') summary.failed += 1
    else {
      saved += storageChange(plan, outcome)
      if (outcome.operations.includes('crop')) summary.cropped += 1
      if (outcome.operations.includes('downscale')) summary.downscaled += 1
      if (outcome.operations.includes('recompress')) summary.recompressed += 1
      if (outcome.operations.includes('metadata')) summary.metadataStripped += 1
    }
  }
  summary.after = Math.max(0, before - saved)
  return summary
}

/**
 * What one new file does to the storage, by the same rule the estimate and the
 * result use: a replacement swaps the original for the new file; a fork adds the
 * new file and keeps the original, which other uses still need – so it grows.
 */
function storageChange(plan: AssetPlan, outcome: { before: number; after: number }): number {
  return plan.mode === 'fork' ? -outcome.after : outcome.before - outcome.after
}

/** Whether applying the analysis would change anything at all. */
export function hasChanges(analysis: ImageAnalysis): boolean {
  return (
    analysis.duplicates.length > 0 ||
    analysis.items.some((item) => item.outcome.kind === 'optimized')
  )
}

/* ------------------------------------------------------------------ *
 * Applying
 * ------------------------------------------------------------------ */

export interface ApplyDependencies {
  repository: SlaidsRepository
  /**
   * The document as the editor holds it right now. The analysis was made
   * against a particular document, and is applied only to that one: a crop
   * moved since the analysis would otherwise be cut where it used to be.
   */
  current: () => Presentation | null
  /**
   * Put the rewritten document in the editor. Irreversible; see the store.
   * `replacements` goes from every file the document stopped naming to the file
   * now shown in its place, for whoever kept an id from before.
   */
  commit: (presentation: Presentation, replacements: ReadonlyMap<string, string>) => void
  /** Store the committed document. Resolves `true` once it is stored. */
  save: () => Promise<boolean>
  /**
   * Register work to run once *some* write has landed — see
   * `AutosaveController.afterSave`.
   *
   * The save right after the rewrite can fail while autosave keeps retrying it,
   * and the files the rewrite replaced must go when that retry succeeds. Left
   * to the one save attempt, they would stay in the store for good: the
   * document no longer names them, so no later optimisation run finds them, and
   * `deleteOrphanAssets` only reclaims files whose whole presentation is gone.
   *
   * Optional: without it a failed save simply keeps both sets of files, which
   * is safe but leaks. The task verifies the stored document itself, so it is
   * harmless whenever it runs — or never runs.
   */
  onceSaved?: (task: () => Promise<void>) => void
  /**
   * Where the stored document is read back once the rewrite is saved
   * (`reclaimReplacedAssets`) – also when that runs later from `onceSaved`.
   *
   * Not the editor's own repository in the app (`detachedRepository()`): a read
   * there moves the version that repository believes the editor builds on, and
   * this reading is never taken into the editor. A change saved elsewhere
   * between the save and the read would then be overwritten by the editor's
   * next save instead of being refused as a conflict.
   *
   * Only the reading goes here. The replaced files are deleted through
   * `repository`, which a delete leaves the version memory of alone, and whose
   * own retry queue (`deleteOrphanAssets`) then keeps any removal that failed –
   * a short-lived reader would take it with it.
   */
  reader: SlaidsRepository
  onProgress?: (progress: ProgressReport) => void
}

export interface ApplyReport {
  /** Files that were replaced or merged away, and are gone from the store. */
  replaced: number
  /** Files whose new version could not be stored; their originals stand. */
  failed: { ref: AssetRef; message: string }[]
  /** Whether the rewritten document reached the store. */
  saved: boolean
  /** Old files that could not be deleted after the save. Orphans, never holes. */
  orphaned: string[]
  /**
   * Old files still waiting for the rewritten document to reach the store.
   * They are deleted by `onceSaved` when it does, and kept when it never does.
   */
  deferred: string[]
  /**
   * The storage's net change, counting only what actually happened: bytes of
   * old files really deleted (`freedBytes`) minus bytes of new files stored
   * and kept (`addedBytes`). Negative when the storage grew – a fork keeps its
   * original, and an old file that could not be deleted, or whose deletion
   * waits for the save, has freed nothing yet.
   */
  savedBytes: number
  /** Bytes of the new files the document now shows, all of them stored. */
  addedBytes: number
  /** Bytes of the old files that are confirmed gone from the store. */
  freedBytes: number
  /** New files that were added beside an original that stays (forks). */
  forked: number
  /**
   * Every file the document no longer names, to the file now shown in its
   * place — for whoever kept an id from before (the theme's restore point).
   * A file replaced in one panel only is still named, and is not here.
   */
  replacements: Map<string, string>
}

export class StaleAnalysisError extends Error {
  constructor() {
    super('Presentasjonen er endret siden analysen ble gjort. Analyser bildene på nytt.')
    this.name = 'StaleAnalysisError'
  }
}

/**
 * Make the analysis so. See the module comment for the order and why.
 *
 * Returns rather than throws for everything that can go wrong with one file;
 * throws only when nothing at all can be done — the document moved on, or the
 * commit itself was refused.
 */
export async function applyImageOptimization(
  analysis: ImageAnalysis,
  deps: ApplyDependencies,
): Promise<ApplyReport> {
  const { repository } = deps
  const progress = deps.onProgress ?? (() => undefined)
  const live = deps.current()
  if (!live || presentationRevision(live) !== presentationRevision(analysis.source)) {
    throw new StaleAnalysisError()
  }

  const report: ApplyReport = {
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
  }
  const presentationId = analysis.source.id

  // 1. Store every new file, under a new id. Nothing references them yet, so a
  //    failure here has nothing to undo but the file itself.
  const stored: { item: AnalysisItem; ref: AssetRef; blob: Blob }[] = []
  const optimizedItems = analysis.items.filter((item) => item.outcome.kind === 'optimized')
  for (const [index, item] of optimizedItems.entries()) {
    if (item.outcome.kind !== 'optimized') continue
    progress({ phase: 'storing', done: index, total: optimizedItems.length, name: item.plan.ref.name })
    try {
      await repository.putAsset(presentationId, item.outcome.ref, item.outcome.blob)
      stored.push({ item, ref: item.outcome.ref, blob: item.outcome.blob })
    } catch (error) {
      report.failed.push({
        ref: item.plan.ref,
        message: error instanceof Error ? error.message : 'Kunne ikke lagre den nye filen.',
      })
    }
  }

  // 2. Rewrite the document: every stored file takes its original's place.
  let next = analysis.presentation
  const toDelete: string[] = analysis.duplicates.map((duplicate) => duplicate.ref.id)
  // The size of every file that may go, for counting what really went.
  const sizes = new Map(analysis.duplicates.map((duplicate) => [duplicate.ref.id, duplicate.ref.byteSize]))
  for (const duplicate of analysis.duplicates) report.replacements.set(duplicate.ref.id, duplicate.keptId)
  for (const entry of stored) {
    const { plan } = entry.item
    const replaced = replaceAssetUses(next, {
      fromId: plan.ref.id,
      to: entry.ref,
      only: plan.only ?? undefined,
      recentre: plan.raster?.crop ?? false,
    })
    if (!replaced.ok) {
      // The document would not take it: the stored file is unreferenced, so it
      // goes straight back out, and the original stands.
      await discard(repository, entry.ref.id)
      report.failed.push({ ref: plan.ref, message: replaced.error.message })
      continue
    }
    next = replaced.value
    if (plan.only && analysis.retained.has(plan.ref.id) && !next.assets.some((asset) => asset.id === plan.ref.id)) {
      // Sonen fikk sin egen beskårne kopi; originalen holdes hel utenfor
      // dokumentet og blir liggende, slik en fjernet logo blir det.
      next = { ...next, assets: [...next.assets, plan.ref] }
    }
    primeAssetCache(entry.ref.id, { ref: entry.ref, blob: entry.blob })
    report.addedBytes += entry.ref.byteSize
    report.replaced += 1
    // A fork leaves the original in use; a replacement leaves it referenced by
    // nothing, which is when — and only when — its bytes may go.
    if (!next.assets.some((asset) => asset.id === plan.ref.id)) {
      toDelete.push(plan.ref.id)
      sizes.set(plan.ref.id, plan.ref.byteSize)
      report.replacements.set(plan.ref.id, entry.ref.id)
    } else {
      report.forked += 1
    }
  }
  report.replaced += analysis.duplicates.length

  if (next === analysis.presentation && analysis.duplicates.length === 0) {
    // Nothing landed. The document is untouched and there is nothing to save.
    return report
  }

  // 3. Commit and save. The old files are still there, so a save that does not
  //    land leaves the stored document consistent with the stored files.
  deps.commit(next, report.replacements)
  progress({ phase: 'saving', done: 0, total: 1 })
  report.saved = await deps.save()

  if (!report.saved) {
    // Not stored *yet*. Autosave keeps retrying the write for as long as the
    // editor is mounted, so the files this rewrite replaced are not abandoned —
    // they go with whichever attempt lands. If none ever does, the stored
    // document is still the old one and they are still exactly what it needs.
    report.deferred = toDelete
    report.savedBytes = -report.addedBytes
    deps.onceSaved?.(async () => {
      await reclaimReplacedAssets(deps, presentationId, toDelete)
    })
    return report
  }

  // 4. Only now are the old files unreferenced by anything stored anywhere.
  progress({ phase: 'cleaning', done: 0, total: toDelete.length })
  report.orphaned = await reclaimReplacedAssets(deps, presentationId, toDelete, (done) =>
    progress({ phase: 'cleaning', done, total: toDelete.length }),
  )
  const kept = new Set(report.orphaned)
  report.freedBytes = toDelete.reduce((sum, id) => sum + (kept.has(id) ? 0 : (sizes.get(id) ?? 0)), 0)
  report.savedBytes = report.freedBytes - report.addedBytes
  return report
}

/**
 * Delete the files the *stored* document has stopped pointing at, and only
 * those. Answers with the ids whose bytes are still there.
 *
 * The check is the point. This runs at two different moments — right after the
 * rewrite is saved, and again from `onceSaved` when that save had to be
 * retried — and by the second one the world may have moved: the editor may have
 * been left with the write still pending, in which case the stored document is
 * the *old* one and these files are precisely what it shows. So the stored
 * document is read and asked, every time, and a file it still names is left
 * alone. That makes the call safe to make whenever, and twice.
 *
 * A document that cannot be read leaves everything as it is: not knowing is a
 * reason to keep a file, never to delete one.
 *
 * The stored document is read through `stores.reader`, never the editor's own
 * repository, and the files are deleted through `stores.repository`: see
 * `ApplyDependencies.reader`.
 */
export async function reclaimReplacedAssets(
  stores: Pick<ApplyDependencies, 'reader' | 'repository'>,
  presentationId: string,
  ids: readonly string[],
  onProgress?: (done: number) => void,
): Promise<string[]> {
  if (ids.length === 0) return []
  let referenced: Set<string>
  try {
    const stored = await stores.reader.loadPresentation(presentationId)
    referenced = new Set(stored.assets.map((asset) => asset.id))
  } catch {
    return [...ids]
  }

  const kept: string[] = []
  for (const [index, id] of ids.entries()) {
    onProgress?.(index)
    if (referenced.has(id)) {
      kept.push(id)
      continue
    }
    forgetCachedAsset(id)
    if (!(await discard(stores.repository, id))) kept.push(id)
  }
  return kept
}

/** Remove a file's bytes, best effort. `true` when they are gone. */
async function discard(repository: SlaidsRepository, id: string): Promise<boolean> {
  try {
    return await repository.deleteAsset(id)
  } catch {
    return false
  }
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new Error('Analysen ble avbrutt.')
}
