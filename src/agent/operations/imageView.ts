/**
 * Ett bilde fra presentasjonen, slik at den som spør, kan se det.
 *
 * `render_slide_preview` viser bildet slik det står på sliden: beskåret, lite og
 * med tekst over. Her kommer selve bildefilen, uten sliden, til å kontrollere
 * motivet og til å sammenligne med når et bilde skal lages på nytt eller en serie
 * skal fortsette i en ny samtale.
 *
 * Svaret er en nedskalert kopi. Den lagrede filen kan være flere megabyte, og
 * det er verken nødvendig for å se på den eller mulig å sende i alle klienter.
 */

import { z } from 'zod'
import { rasterFacts } from '../../domain/imageMetadata'
import { scaledDown } from '../../domain/imageOptimization'
import { presentationRevision } from '../../domain/revision'
import { blobToBytes } from '../../persistence/blob'
import { agentImage, type AgentImage } from '../image'
import { assetIdSchema, defineOperation, presentationIdSchema } from '../operation'
import { loadPresentation } from '../presentation'
import { agentErr, agentOk, type AgentResult } from '../types'

/** Lengste side i svaret, i piksler. */
export const IMAGE_VIEW_EDGE = { min: 128, default: 1024, max: 2048 } as const

export interface ImageView {
  presentationId: string
  revision: string
  assetId: string
  name: string
  /** Målene på den lagrede filen. `image` sier hvor stor kopien er. */
  storedWidth: number
  storedHeight: number
  /** Bare med når bildet er oppgitt å være laget av en bildegenerator. */
  aiGenerated?: true
  image: AgentImage
}

export const getImage = defineOperation({
  name: 'get_image',
  summary:
    'Se ett rasterbilde som ligger i presentasjonen, uten sliden rundt. Bruk det til å kontrollere motivet, og til å se på et bilde før det lages på nytt eller en serie fortsetter. ' +
    'Endrer ingenting. Bildet er en nedskalert kopi og kommer som en image-blokk over MCP. Det viser deg bildet; om klientens bildeverktøy også kan bruke det som referanse, avgjør klienten. ' +
    'Skal du se hvordan bildet tar seg ut på sliden, med utsnitt og tekst, bruk forhåndsvisningen av sliden.',
  mutates: false,
  scopes: ['presentations:read'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    assetId: assetIdSchema.describe('Bildefilen, slik id-en står i bildeplanen, i inspeksjonen av sliden eller i listen over filer.'),
    maxEdge: z
      .number()
      .int()
      .min(IMAGE_VIEW_EDGE.min)
      .max(IMAGE_VIEW_EDGE.max)
      .default(IMAGE_VIEW_EDGE.default)
      .describe('Lengste side i piksler. Et mindre bilde forstørres ikke.'),
  }),
  async run(context, input): Promise<AgentResult<ImageView>> {
    const { presentationId, assetId } = input
    if (!context.processRaster) {
      return agentErr('PREVIEW_UNAVAILABLE', 'Denne Slaids-installasjonen kan ikke vise bildefiler.', { presentationId, assetId })
    }
    const loaded = await loadPresentation(context, presentationId)
    if (!loaded.ok) return loaded
    // Bare filer presentasjonen selv fører opp, uansett hva lageret ellers har.
    const ref = loaded.value.assets.find((asset) => asset.id === assetId)
    if (!ref) return agentErr('ASSET_NOT_FOUND', 'Presentasjonen har ingen fil med den id-en.', { presentationId, assetId })
    if (ref.isVector) {
      return agentErr('UNSUPPORTED_MEDIA_TYPE', 'Filen er en vektorfil. Se den på sliden med forhåndsvisningen.', { presentationId, assetId })
    }
    const stored = await context.repository.getAsset(assetId)
    if (!stored) return agentErr('ASSET_NOT_FOUND', 'Bildefilen finnes ikke i lageret lenger.', { presentationId, assetId })

    const natural = { width: ref.width, height: ref.height }
    const bytes = await blobToBytes(stored.blob)
    try {
      const { mimeType, width, height, ...drawn } = await context.processRaster({
        bytes,
        mimeType: ref.mimeType,
        natural,
        source: { x: 0, y: 0, ...natural },
        target: scaledDown(natural, input.maxEdge / Math.max(natural.width, natural.height)),
        lossySource: rasterFacts(bytes, ref.mimeType).lossy,
      })
      return agentOk({
        presentationId,
        revision: presentationRevision(loaded.value),
        assetId,
        name: ref.name,
        storedWidth: ref.width,
        storedHeight: ref.height,
        ...(ref.aiGenerated ? { aiGenerated: true as const } : {}),
        image: agentImage({ mimeType, width, height, bytes: drawn.bytes }),
      })
    } catch (error) {
      console.error('slaids-agent: bildet kunne ikke tegnes', error)
      return agentErr('PREVIEW_FAILED', 'Bildet kunne ikke gjøres klart til visning. Se det på sliden med forhåndsvisningen.', { presentationId, assetId })
    }
  },
})

export const imageViewOperations = [getImage]
