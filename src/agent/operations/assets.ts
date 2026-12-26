/**
 * Asset operations.
 *
 * The image policy in one place (see `IMPLEMENTATION_PLAN.md` §44): Slaids does
 * not generate pictures and does not call any image provider. An agent that
 * wants a raster picture in a deck brings one it already has — `upload_asset` —
 * and an agent that wants a drawing writes the vector markup for it —
 * `create_svg_asset`. Both end in the same place: a stored file with an
 * `assetId`, which `set_zone_asset` then puts in a zone — where it fills the
 * zone edge to edge and is cropped, never letterboxed.
 *
 * There is deliberately no `generate_image_asset`.
 *
 * `delete_asset` is the way back out, and it is the operation with the sharpest
 * rule on it: a file may only leave once the deck shows it nowhere, so cleaning
 * up can never be what breaks a slide.
 */

import { z } from 'zod'
import { RASTER_POLICY, VECTOR_POLICY } from '../design'
import {
  hasAsset,
  pruneAssets,
  removeAsset,
  setImageAsset,
  setZoneContent,
  usedAssetIds,
  withoutDepositSlot,
} from '../../domain/commands'
import { createImage, imagePanelOf } from '../../domain/content'
import { findLeaf } from '../../domain/layout'
import { findContentSlide } from '../../domain/presentation'
import { err, ok } from '../../domain/result'
import type { AssetRef } from '../../domain/types'
import {
  FILE_CONTENT_SHAPE,
  fileContentSchema,
  readFileContent,
  transportFileContentSchema,
} from '../binary'
import { deleteAssetFile, storeAsset, type StoredAssetResult } from '../assetStore'
import {
  assetIdSchema,
  aiGeneratedSchema,
  assetNameSchema,
  defineOperation,
  dispositionSchema,
  expectedRevisionSchema,
  nodeIdSchema,
  presentationIdSchema,
  slideIdSchema,
} from '../operation'
import { loadPresentation, mutatePresentation, sandboxIdsAdded, structuralOptions } from '../presentation'
import { agentOk, fromDomainError, type AgentResult } from '../types'

/* ------------------------------------------------------------------ *
 * upload_asset
 * ------------------------------------------------------------------ */

const CONTENT_DESCRIPTION =
  `Selve filen. Base64 (eller en data-URL) for et JSON-transport; ren tekst for SVG. ${FILE_CONTENT_SHAPE}`

const uploadAssetInput = z.strictObject({
  presentationId: presentationIdSchema,
  expectedRevision: expectedRevisionSchema,
  name: assetNameSchema,
  aiGenerated: aiGeneratedSchema.optional(),
  content: fileContentSchema.describe(
    `${CONTENT_DESCRIPTION} In-process kan en kaller også sende bytes eller en Blob.`,
  ),
})

/**
 * The published contract: only the forms a request can actually contain.
 *
 * A REST layer converts its multipart body to bytes and an MCP adapter decodes
 * base64 before calling in; neither of them can put a `Blob` in a JSON payload,
 * so neither of them is told it may.
 */
const uploadAssetTransportInput = z.strictObject({
  presentationId: presentationIdSchema,
  expectedRevision: expectedRevisionSchema,
  name: assetNameSchema,
  aiGenerated: aiGeneratedSchema.optional(),
  content: transportFileContentSchema.describe(CONTENT_DESCRIPTION),
})

export const uploadAsset = defineOperation({
  name: 'upload_asset',
  summary:
    'Lagre en ferdig bildefil i en presentasjon og få tilbake en assetId. Slaids genererer ikke bilder selv; filen kommer fra ditt eget miljø. En fil med nøyaktig samme bytes som en presentasjonen alt har, lagres ikke igjen: svaret peker på den eksisterende filen, med deduplicated: true. ' +
    RASTER_POLICY.join(' '),
  mutates: true,
  scopes: ['assets:write'],
  input: uploadAssetInput,
  transportInput: uploadAssetTransportInput,
  async run(context, input): Promise<AgentResult<StoredAssetResult>> {
    const bytes = await readFileContent(input.content)
    if (!bytes.ok) return fromDomainError(bytes.error)

    // No width/height from the caller: the size comes out of the bitstream, or
    // the file is not stored. A parameter would be a claim, not a measurement.
    return storeAsset(context, {
      presentationId: input.presentationId,
      expectedRevision: input.expectedRevision,
      name: input.name,
      aiGenerated: input.aiGenerated,
      bytes: bytes.value,
    })
  },
})

/* ------------------------------------------------------------------ *
 * create_svg_asset
 * ------------------------------------------------------------------ */

const createSvgAssetInput = z.strictObject({
  presentationId: presentationIdSchema,
  expectedRevision: expectedRevisionSchema,
  name: assetNameSchema,
  svgMarkup: z
    .string()
    .min(1)
    .describe(
      'Selve SVG-markupen. Må ha <svg> som rotelement og en viewBox eller width/height. Skript, hendelsesattributter og eksterne referanser avvises; ukjente elementer og attributter fjernes.',
    ),
})

export const createSvgAsset = defineOperation({
  name: 'create_svg_asset',
  summary:
    'Lag en vektorfil direkte fra SVG-markup og få tilbake en assetId. Markup som saneres til nøyaktig samme fil som en presentasjonen alt har, gjenbruker den (deduplicated: true). ' +
    VECTOR_POLICY.join(' '),
  mutates: true,
  scopes: ['assets:write'],
  input: createSvgAssetInput,
  run(context, input): Promise<AgentResult<StoredAssetResult>> {
    // Sanitising, sizing and storing is `storeAsset`'s job; this operation only
    // exists because "here is markup" is a different thing to say than "here is
    // a file", and an agent should not have to encode text as a file to say it.
    return storeAsset(context, {
      presentationId: input.presentationId,
      expectedRevision: input.expectedRevision,
      name: ensureSvgName(input.name),
      bytes: new TextEncoder().encode(input.svgMarkup),
      declaredKind: 'svg',
    })
  },
})

/** A vector file is easier to recognise later if its name says so. */
function ensureSvgName(name: string): string {
  return /\.svg$/i.test(name) ? name : `${name}.svg`
}

/* ------------------------------------------------------------------ *
 * set_zone_asset
 * ------------------------------------------------------------------ */

const setZoneAssetInput = z.strictObject({
  presentationId: presentationIdSchema,
  expectedRevision: expectedRevisionSchema,
  slideId: slideIdSchema,
  nodeId: nodeIdSchema,
  assetId: assetIdSchema,
  replace: z
    .boolean()
    .default(false)
    .describe('Sett til true for å erstatte innhold som allerede ligger i sonen.'),
  replacedDisposition: dispositionSchema.describe('Hva som skjer med innholdet som erstattes.'),
})

export interface ZoneAssetPlacement {
  presentationId: string
  slideId: string
  nodeId: string
  assetId: string
  /** How many pieces of displaced content were parked in the sandbox. */
  movedToSandbox: number
  discarded: number
  /** The sandbox items this call actually created. */
  sandboxItemIds: string[]
}

export const setZoneAsset = defineOperation({
  name: 'set_zone_asset',
  summary:
    'Plasser en eksisterende fil som innholdet i en sone. Bildet fyller sonen helt og beskjæres om formatet ikke passer; bruk set_image_focus for å velge utsnitt. Venter sonen allerede på en fil – den er satt til `image` eller `titled-image-card` og har ingen ennå – beholder den typen og korttittelen sin. Ellers blir sonen et bart `image`, så skal bildet være ett navngitt medlem i en serie, setter du innholdstypen først.',
  mutates: true,
  scopes: ['presentations:write'],
  input: setZoneAssetInput,
  run(context, input): Promise<AgentResult<ZoneAssetPlacement>> {
    return mutatePresentation(context, input, (presentation) => {
      if (!hasAsset(presentation, input.assetId)) {
        // Checked here rather than left to the renderer: a zone pointing at a
        // file that does not exist is a broken slide, not a placement.
        return err('ASSET_NOT_FOUND', 'Presentasjonen har ingen fil med den id-en.', {
          assetId: input.assetId,
        })
      }

      /*
       * A picture kind with no file in it yet is a zone *waiting* for one, not
       * occupied content: filling it keeps the card's title, its crop and its
       * caption, and there is nothing to displace, so `replace` has nothing to
       * protect. A panel that already shows a file is ordinary content and goes
       * through the ordinary rule.
       */
      const slide = findContentSlide(presentation, input.slideId)
      const existing = slide ? (findLeaf(slide.root, input.nodeId)?.content ?? null) : null
      const empty = existing ? imagePanelOf(existing) : null
      if (empty && !empty.assetId) {
        const swapped = setImageAsset(presentation, {
          slideId: input.slideId,
          nodeId: input.nodeId,
          assetId: input.assetId,
          ...structuralOptions(context),
        })
        if (!swapped.ok) return swapped
        return ok({
          presentation: withoutDepositSlot(presentation, swapped.value, input),
          value: {
            presentationId: input.presentationId,
            slideId: input.slideId,
            nodeId: input.nodeId,
            assetId: input.assetId,
            movedToSandbox: 0,
            discarded: 0,
            sandboxItemIds: [],
          },
        })
      }

      const placed = setZoneContent(presentation, {
        slideId: input.slideId,
        nodeId: input.nodeId,
        content: createImage(input.assetId),
        replace: input.replace,
        replacedDisposition: input.replacedDisposition,
        ...structuralOptions(context),
      })
      if (!placed.ok) return placed

      return ok({
        presentation: withoutDepositSlot(presentation, placed.value.presentation, input),
        value: {
          presentationId: input.presentationId,
          slideId: input.slideId,
          nodeId: input.nodeId,
          assetId: input.assetId,
          movedToSandbox: placed.value.movedToSandbox.length,
          discarded: placed.value.discarded.length,
          sandboxItemIds: sandboxIdsAdded(presentation, placed.value.presentation),
        },
      })
    })
  },
})

/* ------------------------------------------------------------------ *
 * list_assets
 * ------------------------------------------------------------------ */

const listAssetsInput = z.strictObject({ presentationId: presentationIdSchema })

export interface ListedAsset extends AssetRef {
  /** Whether any slide or sandbox item actually shows this file. */
  used: boolean
}

export const listAssets = defineOperation({
  name: 'list_assets',
  summary: 'Filene som er registrert i en presentasjon.',
  mutates: false,
  scopes: ['presentations:read'],
  input: listAssetsInput,
  async run(context, input): Promise<AgentResult<{ assets: ListedAsset[] }>> {
    const loaded = await loadPresentation(context, input.presentationId)
    if (!loaded.ok) return loaded

    const used = usedAssetIds(loaded.value)
    return agentOk({
      assets: loaded.value.assets.map((asset) => ({ ...asset, used: used.has(asset.id) })),
    })
  },
})

/* ------------------------------------------------------------------ *
 * delete_asset
 * ------------------------------------------------------------------ */

export interface DeletedAsset {
  presentationId: string
  assetId: string
  /**
   * Whether the stored bytes went with the reference.
   *
   * The document is written first and the file second, because those two
   * failures cost different things: bytes nothing points at are reclaimed with
   * the presentation, while a document pointing at bytes that are gone is a
   * slide with a hole in it. So `false` here means the file left the deck and
   * an orphan blob was left in the store — the deletion stands, and a caller
   * that cares can retry it. It is never a dangling reference.
   */
  fileRemoved: boolean
}

export const deleteAsset = defineOperation({
  name: 'delete_asset',
  summary:
    'Slett en fil fra en presentasjon, både referansen og selve bytene. Avvises med ASSET_IN_USE så lenge filen vises et sted i dekket.',
  mutates: true,
  // The mirror of `upload_asset`, and the same scope: the authority that put a
  // file in is the authority that takes it out. It is enough *because* the
  // operation is confined to the file list — it refuses while anything shows
  // the file, so it can never remove a picture from a slide, and a token that
  // may only store files cannot use it to edit a deck.
  scopes: ['assets:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    assetId: assetIdSchema,
  }),
  async run(context, input): Promise<AgentResult<DeletedAsset & { revision: string }>> {
    // Two writes, and the order is the whole safety argument. The document goes
    // first: `removeAsset` refuses while the deck still shows the file, so by
    // the time the store is touched the bytes are provably unreferenced. A
    // refusal returns before either write — the document is never saved and the
    // file is never touched — which is what makes the rejection atomic without
    // a transaction spanning two stores.
    const removed = await mutatePresentation(context, input, (presentation) => {
      const without = removeAsset(presentation, input.assetId)
      if (!without.ok) return without
      return ok({
        presentation: without.value,
        value: { presentationId: presentation.id, assetId: input.assetId },
      })
    })
    if (!removed.ok) return removed

    return agentOk({ ...removed.value, fileRemoved: await deleteAssetFile(context, input.assetId) })
  },
})

/* ------------------------------------------------------------------ *
 * delete_unused_assets
 * ------------------------------------------------------------------ */

/** Én fil opprydningen tok ut av dekket. */
export interface DeletedUnusedAsset {
  assetId: string
  /** Filens størrelse ifølge referansen, den samme som filoversikten viser. */
  byteSize: number
  /** Om bytene faktisk ble slettet. Se `DeletedAsset.fileRemoved`. */
  fileRemoved: boolean
}

export interface DeletedUnusedAssets {
  presentationId: string
  deleted: DeletedUnusedAsset[]
  /** Etterspurte filer som er i bruk nå, og derfor ble stående. */
  keptInUse: string[]
  /** Etterspurte id-er dekket ikke har (lenger). */
  notFound: string[]
  /** Bytene som faktisk forsvant fra lagringen: bare filer med `fileRemoved`. */
  freedBytes: number
}

/** Mer enn noen presentasjon har filer; grensen holder bare forespørselen liten. */
const MAX_CLEANUP_ASSET_IDS = 2000

export const deleteUnusedAssets = defineOperation({
  name: 'delete_unused_assets',
  summary:
    'Slett alle filer ingenting i presentasjonen viser – på slidene, i sandkassen eller som logo – både referansen og bytene. Med assetIds vurderes bare de filene; en fil som er i bruk når kallet kjøres, blir alltid stående.',
  mutates: true,
  // Samme autoritet som `delete_asset`, og av samme grunn: operasjonen holder
  // seg til fillisten. Den tar bare ut filer dekket ikke viser, så den kan
  // aldri endre en slide.
  scopes: ['assets:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    assetIds: z
      .array(assetIdSchema)
      .min(1)
      .max(MAX_CLEANUP_ASSET_IDS)
      .optional()
      .describe(
        'Bare disse filene vurderes, typisk listen brukeren bekreftet. Hver av dem sjekkes på nytt; en fil som er tatt i bruk siden, står i keptInUse. Utelatt: alle ubrukte filer.',
      ),
  }),
  async run(context, input): Promise<AgentResult<DeletedUnusedAssets & { revision: string }>> {
    // Samme rekkefølge som `delete_asset`. Dokumentet lagres først, vurdert mot
    // det lagrede dokumentet slik det er nå og lagret med vakt mot det, så en
    // samtidig endring gir CONFLICT i stedet for at en fil som nettopp ble tatt
    // i bruk, mister bytene sine. Bytene slettes først når dokumentet som ikke
    // lenger nevner dem, er lagret.
    const pruned = await mutatePresentation(context, input, (presentation) => {
      const result = pruneAssets(presentation, input.assetIds)
      return ok({
        presentation: result.presentation,
        value: { removed: result.removed, inUse: result.inUse, missing: result.missing },
      })
    })
    if (!pruned.ok) return pruned

    const { removed, inUse, missing, revision } = pruned.value
    const deleted: DeletedUnusedAsset[] = []
    for (const ref of removed) {
      deleted.push({
        assetId: ref.id,
        byteSize: ref.byteSize,
        fileRemoved: await deleteAssetFile(context, ref.id),
      })
    }
    return agentOk({
      presentationId: input.presentationId,
      revision,
      deleted,
      keptInUse: inUse,
      notFound: missing,
      freedBytes: deleted.reduce((sum, file) => sum + (file.fileRemoved ? file.byteSize : 0), 0),
    })
  },
})

export const assetOperations = [
  uploadAsset,
  createSvgAsset,
  setZoneAsset,
  listAssets,
  deleteAsset,
  deleteUnusedAssets,
]
