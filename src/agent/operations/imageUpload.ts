/**
 * Én ferdig bildefil fra klienten til en bestemt sone, i ett kall.
 *
 * `upload_asset` og `set_zone_asset` gjør det samme i to steg, men den første
 * trenger bytene i selve kallet. En språkmodell kan ikke skrive ut et bilde på
 * flere megabyte. Her overfører klienten filen med sin egen filmekanisme, og
 * kallet inneholder bare en midlertidig adresse som serveren henter den fra.
 *
 * Tre ting skiller den fra å kjøre de to stegene etter hverandre:
 *
 *  - **Filen og plasseringen lagres i samme skriving.** Dokumentet kan ikke
 *    stå igjen med et bilde som ble lagret, men aldri plassert.
 *  - **Et gjentatt kall er trygt.** Viser sonen alt akkurat denne filen, er
 *    svaret at det er gjort, også når revisjonen er blitt gammel. Et kall som
 *    ble avbrutt, kan derfor alltid sendes på nytt.
 *  - **Et bilde byttes bare når kalleren sier hvilket.** `replaceAssetId` må
 *    være bildet som vises nå. En forsinket opplasting kan dermed ikke legge
 *    seg over et bilde noen har satt inn i mellomtiden.
 *
 * Adressen til filen lagres aldri og gjengis aldri i et svar.
 */

import { z } from 'zod'
import { acceptAsset } from '../../domain/assetIngress'
import { hashBytes } from '../../domain/assetHash'
import { placeZoneImage } from '../../domain/commands'
import { MAX_ASSET_BYTES } from '../../domain/constants'
import { imagePanelOf } from '../../domain/content'
import { newAssetId } from '../../domain/ids'
import { planIncoming, renameForMimeType } from '../../domain/imageOptimization'
import { imageIsAwaited, resolveImagePlan, type PlannedImageStatus } from '../../domain/imagePlan'
import { reconcileKeyframes } from '../../domain/keyframes/integrity'
import { findLeaf } from '../../domain/layout'
import { findContentSlide } from '../../domain/presentation'
import {
  optimizeRaster,
  UnreadableImageError,
  withoutRasterMetadata,
  type RasterFile,
} from '../../domain/rasterOptimization'
import { presentationRevision } from '../../domain/revision'
import type { AssetRef, Presentation } from '../../domain/types'
import { findIdenticalAsset } from '../../persistence/assetDedupe'
import { bytesToBlob } from '../../persistence/blob'
import { deleteAssetFile, resolveAmbiguousRegistration } from '../assetStore'
import {
  ASSET_NAME_MAX_LENGTH,
  aiGeneratedSchema,
  assetIdSchema,
  assetNameSchema,
  defineOperation,
  expectedRevisionSchema,
  nodeIdSchema,
  presentationIdSchema,
  slideIdSchema,
} from '../operation'
import {
  describeFailure,
  loadPresentation,
  revisionConflict,
  savePresentation,
  storageFailure,
  structuralOptions,
} from '../presentation'
import {
  agentErr,
  agentOk,
  fromDomainError,
  type AgentContext,
  type AgentFailure,
  type AgentResult,
} from '../types'

/**
 * Filen slik ChatGPT leverer den til et felt som er deklarert som fil.
 *
 * De fire feltene er OpenAIs egen kontrakt, og alle må stå i skjemaet. Bare de
 * to første er alltid med. Skjemaet er ikke strengt, så et nytt felt fra dem
 * ikke stanser hver opplasting.
 */
const clientFileSchema = z.object(
  {
    download_url: z.string().min(1).describe('Midlertidig adresse til filen. Fylles ut av klienten.'),
    file_id: z.string().describe('Klientens id for filen. Fylles ut av klienten.'),
    mime_type: z.string().optional().describe('Klientens påstand om filtypen. Slaids leser typen fra filen.'),
    file_name: z.string().optional().describe('Filnavnet hos klienten.'),
  },
  'Feltet må være en fil klienten overfører, ikke tekst, base64 eller en filsti.',
)

const uploadImageInput = z.strictObject({
  presentationId: presentationIdSchema,
  slideId: slideIdSchema,
  nodeId: nodeIdSchema,
  file: clientFileSchema.describe(
    'Én bildefil fra samtalen: PNG, JPEG eller WebP. Legg ved selve filen; klienten overfører den. Skriv aldri base64, en filsti eller en adresse her.',
  ),
  name: assetNameSchema
    .optional()
    .describe('Et beskrivende filnavn, slik det vises i Slaids. Utelatt brukes navnet filen har.'),
  replaceAssetId: assetIdSchema
    .optional()
    .describe(
      'Bare når bildet i sonen skal byttes ut: id-en til bildet som vises der nå. Er det et annet bilde der, avvises kallet i stedet for å overskrive det.',
    ),
  aiGenerated: aiGeneratedSchema.optional(),
  expectedRevision: expectedRevisionSchema.describe(
    'Revisjonen kallet bygger på. Utelat den når du laster opp flere bilder etter hverandre; en opptatt sone overskrives uansett ikke.',
  ),
})

type UploadImageInput = z.output<typeof uploadImageInput>

export interface UploadedImage {
  success: true
  presentationId: string
  slideId: string
  nodeId: string
  assetId: string
  name: string
  mimeType: string
  width: number
  height: number
  /** Størrelsen på filen slik den ble mottatt. */
  originalSizeBytes: number
  /** SHA-256 av den mottatte filen, så den kan sammenlignes med kilden. */
  originalSha256: string
  /** Størrelsen på filen slik den er lagret. */
  storedSizeBytes: number
  /** Den lagrede filen er en mindre utgave av den mottatte. */
  optimized: boolean
  /** De tre stegene hver for seg. Et svar uten feil betyr at alle er gjort. */
  received: true
  stored: true
  placed: true
  /** Filen fantes i presentasjonen fra før og ble gjenbrukt. */
  deduplicated: boolean
  /** Sonen viste alt akkurat denne filen, så ingenting ble endret. */
  alreadyPlaced: boolean
  /** Bildet som ble byttet ut. Filen finnes fortsatt i presentasjonen. */
  replacedAssetId: string | null
  /** Oppføringen i bildeplanen og hvor mange bilder som gjenstår. `null` når sonen ikke er i planen. */
  imagePlan: { imagePlanId: string; number: number; status: PlannedImageStatus; remaining: number } | null
  revision: string
}

export const uploadImage = defineOperation({
  name: 'upload_image',
  summary:
    'Last opp én ferdig bildefil fra samtalen og sett den inn i en bestemt sone, i ett kall. Filen overføres av klienten i feltet file, uten base64. ' +
    'Sonen må være tom eller ha innholdstypen `image` eller `titled-image-card`; innholdstype, korttittel, bildetekst, utsnitt og nøkkelbilder beholdes, og en automatisk plassholdertekst fjernes. En tom sone blir et `image`. ' +
    'Slaids kontrollerer filen, fjerner metadata og lagrer den i passende størrelse; ikke krymp eller komprimer den først. ' +
    'Ett bilde per kall, og kallene kan komme rett etter hverandre. Feiler eller avbrytes et kall, send det samme på nytt: et bilde som alt er på plass, settes ikke inn to ganger. ' +
    'Et bilde som alt vises i sonen, byttes bare når replaceAssetId navngir det. ' +
    'Kan ikke klienten overføre filer, bruk upload_asset og set_zone_asset.',
  mutates: true,
  scopes: ['assets:write', 'presentations:write'],
  input: uploadImageInput,
  fileParams: ['file'],
  // Et byttet bilde blir liggende i presentasjonens filer, og alt annet avvises.
  destructive: false,
  run: runUpload,
})

export const imageUploadOperations = [uploadImage]

/* ------------------------------------------------------------------ *
 * Gangen i kallet
 * ------------------------------------------------------------------ */

async function runUpload(
  context: AgentContext,
  input: UploadImageInput,
): Promise<AgentResult<UploadedImage>> {
  const progress: Progress = { received: false, stored: false, placed: false }
  const result = await transfer(context, input, progress)
  return result.ok
    ? result
    : { ok: false, error: { ...result.error, details: { ...result.error.details, transfer: progress } } }
}

/** Hvor langt en opplasting som feilet, kom. */
interface Progress {
  received: boolean
  stored: boolean
  placed: false
}

async function transfer(
  context: AgentContext,
  input: UploadImageInput,
  progress: Progress,
): Promise<AgentResult<UploadedImage>> {
  if (!context.fetchFile) {
    return agentErr(
      'FILE_TRANSFER_UNAVAILABLE',
      'Denne installasjonen kan ikke hente filer fra klienten. Bruk upload_asset og set_zone_asset.',
    )
  }

  // Målet kontrolleres før filen hentes, så en feil sone ikke koster en overføring.
  const refused = await checkTarget(context, input)
  if (refused) return refused

  const fetched = await context.fetchFile(input.file.download_url, MAX_ASSET_BYTES)
  if (!fetched.ok) return fetched
  const received = await receiveImage(context, fetched.value)
  if (!received.ok) return received
  progress.received = true

  return place(context, input, received.value, progress)
}

async function checkTarget(context: AgentContext, input: UploadImageInput): Promise<AgentFailure | null> {
  const loaded = await loadPresentation(context, input.presentationId)
  if (!loaded.ok) return loaded
  const attempt = placedIn(context, loaded.value, input, PROVISIONAL_REF)
  if (!attempt.ok) return attempt
  // Viser sonen et bilde, kan kallet være en gjentakelse av et som lyktes. Det
  // vet vi først når filen er her, så gammel revisjon avgjøres da.
  if (shownAsset(loaded.value, input)) return null
  const conflict = revisionConflict(loaded.value, input.expectedRevision)
  return conflict && !conflict.ok ? conflict : null
}

/** Står for filen når det bare spørres om sonen kan ta imot et bilde. Lagres aldri. */
const PROVISIONAL_REF: AssetRef = {
  id: 'asset_provisional',
  name: 'bilde.png',
  mimeType: 'image/png',
  byteSize: 1,
  width: 1,
  height: 1,
  isVector: false,
}

/* ------------------------------------------------------------------ *
 * Filen
 * ------------------------------------------------------------------ */

interface ReceivedImage {
  original: RasterFile
  originalHash: string
  /** Filen som skal lagres: en mindre utgave, eller originalen. */
  stored: RasterFile
  storedHash: string
}

async function receiveImage(context: AgentContext, bytes: Uint8Array): Promise<AgentResult<ReceivedImage>> {
  // Samme kontroll som all annen opplasting: typen og målene leses fra filen.
  const accepted = acceptAsset(bytes, { raster: 'bitstream' })
  if (!accepted.ok) return fromDomainError(accepted.error)
  if (accepted.value.isVector) {
    return agentErr(
      'UNSUPPORTED_MEDIA_TYPE',
      'Filen er en vektorfil. Send markupen til create_svg_asset, og plasser den med set_zone_asset.',
    )
  }
  const original: RasterFile = { bytes, mimeType: accepted.value.mimeType, ...accepted.value.size }
  let stored: RasterFile
  try {
    stored = await reduced(context, original)
  } catch (error) {
    if (error instanceof UnreadableImageError) return agentErr('INVALID_IMAGE', error.message)
    // Et bilde som ikke lot seg gjøre mindre, er fortsatt et bilde. Editorens
    // egen optimalisering kan ta det siden, men sted og kamera lagres aldri.
    console.error('slaids-agent: bildet ble lagret uten optimalisering', error)
    stored = withoutRasterMetadata(original) ?? original
  }
  const originalHash = await hashBytes(original.bytes)
  return agentOk({
    original,
    originalHash,
    stored,
    storedHash: stored === original ? originalHash : await hashBytes(stored.bytes),
  })
}

async function reduced(context: AgentContext, original: RasterFile): Promise<RasterFile> {
  if (!context.processRaster) return withoutRasterMetadata(original) ?? original
  const outcome = await optimizeRaster(original, planIncoming(original), context.processRaster)
  return outcome.kind === 'unchanged' ? original : outcome.file
}

/* ------------------------------------------------------------------ *
 * Lagring og plassering
 * ------------------------------------------------------------------ */

/**
 * Så mange ganger prøves plasseringen når noen andre lagret i mellomtiden.
 * Flere bilder som lastes opp samtidig, må vente på hverandre én for én.
 */
const MAX_PLACEMENT_ATTEMPTS = 10
const RETRY_DELAY_MS = 150

async function place(
  context: AgentContext,
  input: UploadImageInput,
  image: ReceivedImage,
  progress: Progress,
): Promise<AgentResult<UploadedImage>> {
  const ref: AssetRef = {
    id: newAssetId(),
    name: assetName(input, image.stored.mimeType),
    mimeType: image.stored.mimeType,
    byteSize: image.stored.bytes.byteLength,
    width: image.stored.width,
    height: image.stored.height,
    isVector: false,
    contentHash: image.storedHash,
    ...(input.aiGenerated ? { aiGenerated: true as const } : {}),
  }
  const upload: Upload = { ref, written: false }

  let result = await placeOnce(context, input, image, upload, progress)
  // Uten en revisjon fra kalleren er en konflikt bare et kappløp med en annen
  // lagring. Med en revisjon er den svaret kalleren ba om.
  for (
    let attempt = 1;
    attempt < MAX_PLACEMENT_ATTEMPTS && !result.ok && result.error.code === 'CONFLICT' && !input.expectedRevision;
    attempt += 1
  ) {
    await new Promise((resolve) => setTimeout(resolve, Math.random() * RETRY_DELAY_MS * attempt))
    result = await placeOnce(context, input, image, upload, progress)
  }

  if (!upload.written) return result
  if (result.ok) {
    // Et samtidig kall med samme fil rakk å lagre sin først, og den ble brukt.
    if (result.value.assetId !== ref.id) await deleteAssetFile(context, ref.id)
    return result
  }
  const settled = await resolveAmbiguousRegistration(context, input.presentationId, ref.id, result, (stored) =>
    agentOk(receipt(stored, input, image, ref, { deduplicated: false, alreadyPlaced: false })),
  )
  if (!settled.ok) progress.stored = settled.error.details?.retainedAssetId === ref.id
  return settled
}

interface Upload {
  ref: AssetRef
  /** Bytene ligger i lageret. Filen skrives én gang, uansett hvor mange forsøk plasseringen tar. */
  written: boolean
}

async function placeOnce(
  context: AgentContext,
  input: UploadImageInput,
  image: ReceivedImage,
  upload: Upload,
  progress: Progress,
): Promise<AgentResult<UploadedImage>> {
  const loaded = await loadPresentation(context, input.presentationId)
  if (!loaded.ok) return loaded
  const presentation = loaded.value
  const revision = presentationRevision(presentation)
  const shown = shownAsset(presentation, input)

  const identical = await findStored(context, presentation, image, shown)
  if (identical) progress.stored = true
  if (identical && identical.id === shown) {
    return agentOk(receipt(presentation, input, image, identical, { deduplicated: true, alreadyPlaced: true }))
  }

  const conflict = revisionConflict(presentation, input.expectedRevision, revision)
  if (conflict) return conflict
  if (shown !== (input.replaceAssetId ?? null)) return unexpectedImage(input, shown)

  // Plasseringen prøves før noe skrives, så en avvisning ikke etterlater en fil.
  const ref = identical ?? upload.ref
  const placed = placedIn(context, presentation, input, ref)
  if (!placed.ok) return placed

  if (!identical && !upload.written) {
    try {
      await context.repository.putAsset(input.presentationId, ref, bytesToBlob(image.stored.bytes, ref.mimeType))
    } catch (error) {
      return storageFailure(error, 'Kunne ikke lagre filen.', { name: ref.name })
    }
    upload.written = true
    progress.stored = true
  }

  const saved = await savePresentation(context, reconcileKeyframes(presentation, placed.value), revision)
  if (!saved.ok) return saved
  return agentOk(
    receipt(saved.value, input, image, ref, { deduplicated: identical !== null, alreadyPlaced: false }),
  )
}

/** Dokumentet med filen registrert og satt inn i sonen. Bare en tom sone eller et bilde tar imot. */
function placedIn(
  context: AgentContext,
  presentation: Presentation,
  input: UploadImageInput,
  asset: AssetRef,
): AgentResult<Presentation> {
  const placed = placeZoneImage(presentation, {
    slideId: input.slideId,
    nodeId: input.nodeId,
    asset,
    ...structuralOptions(context),
  })
  return placed.ok
    ? agentOk(placed.value.presentation)
    : { ok: false, error: describeFailure(presentation, placed.error, input, context) }
}

/** Bildet sonen viser nå, eller `null` når den venter på et. */
function shownAsset(presentation: Presentation, input: UploadImageInput): string | null {
  const slide = findContentSlide(presentation, input.slideId)
  const content = slide ? findLeaf(slide.root, input.nodeId)?.content : null
  return (content && imagePanelOf(content)?.assetId) || null
}

/**
 * Filen presentasjonen alt har, enten som den ble mottatt eller som den lagres.
 * Bildet i sonen kommer først, så en kopi et annet sted ikke skjuler at det alt
 * er på plass.
 */
async function findStored(
  context: AgentContext,
  presentation: Presentation,
  image: ReceivedImage,
  shown: string | null,
): Promise<AssetRef | null> {
  const inZone = presentation.assets.filter((asset) => asset.id === shown)
  const versions = [
    { ...image.stored, hash: image.storedHash },
    ...(image.stored === image.original ? [] : [{ ...image.original, hash: image.originalHash }]),
  ]
  // Begge utgavene prøves mot bildet i sonen før noen av dem prøves mot resten:
  // presentasjonen kan ha den ene et annet sted og den andre her.
  for (const assets of [inZone, presentation.assets]) {
    for (const { bytes, mimeType, hash } of versions) {
      const candidates = { ...presentation, assets }
      const found = await findIdenticalAsset(context.repository, candidates, { bytes, mimeType, hash })
      if (found) return found.ref
    }
  }
  return null
}

function unexpectedImage(input: UploadImageInput, currentAssetId: string | null): AgentFailure {
  const { presentationId, slideId, nodeId } = input
  return {
    ok: false,
    error: {
      code: currentAssetId ? 'TARGET_OCCUPIED' : 'TARGET_EMPTY',
      message: currentAssetId
        ? 'Sonen viser allerede et annet bilde, og det er ikke overskrevet. Skal det byttes ut, oppgi id-en i currentAssetId som replaceAssetId.'
        : 'Bildet som skulle byttes ut, vises ikke lenger i sonen. Les sliden på nytt, og utelat replaceAssetId for å fylle en tom sone.',
      details: { presentationId, slideId, nodeId, currentAssetId },
    },
  }
}

/** Navnet kalleren ga, eller filens eget, med endelsen til formatet som lagres. */
function assetName(input: UploadImageInput, mimeType: string): string {
  const own = input.file.file_name?.split(/[\\/]/).pop()?.trim().slice(0, ASSET_NAME_MAX_LENGTH)
  return renameForMimeType(input.name ?? (own || 'Bilde'), mimeType)
}

function receipt(
  presentation: Presentation,
  input: UploadImageInput,
  image: ReceivedImage,
  ref: AssetRef,
  outcome: { deduplicated: boolean; alreadyPlaced: boolean },
): UploadedImage {
  const plan = resolveImagePlan(presentation)
  const planned = plan.find((image) => image.slideId === input.slideId && image.nodeId === input.nodeId)
  return {
    success: true,
    presentationId: input.presentationId,
    slideId: input.slideId,
    nodeId: input.nodeId,
    assetId: ref.id,
    name: ref.name,
    mimeType: ref.mimeType,
    width: ref.width,
    height: ref.height,
    originalSizeBytes: image.original.bytes.byteLength,
    originalSha256: image.originalHash,
    storedSizeBytes: ref.byteSize,
    optimized: ref.byteSize < image.original.bytes.byteLength,
    received: true,
    stored: true,
    placed: true,
    ...outcome,
    replacedAssetId: outcome.alreadyPlaced ? null : (input.replaceAssetId ?? null),
    imagePlan: planned
      ? {
          imagePlanId: planned.plan.id,
          number: planned.number,
          status: planned.status,
          remaining: plan.filter(imageIsAwaited).length,
        }
      : null,
    revision: presentationRevision(presentation),
  }
}
