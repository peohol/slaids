/**
 * Når slides begynner, for agenter (IMPLEMENTATION_PLAN.md § 24.3): én
 * skriveoperasjon over de samme kommandoene editoren bruker, og visningene
 * `inspect_slide` og `get_presentation` leser. Ingen regel står her.
 */

import { z } from 'zod'
import { setDeckSlideStart, setSlideStart } from '../../domain/commands'
import { ok } from '../../domain/result'
import {
  SLIDE_START_DEFAULT_WAIT_MS,
  SLIDE_START_KINDS,
  SLIDE_START_MAX_WAIT_MS,
  effectiveSlideStart,
  slideStartWait,
} from '../../domain/slideStart'
import { findSlide } from '../../domain/presentation'
import type { Presentation, Slide, SlideStart, SlideStartKind } from '../../domain/types'
import { defineOperation, expectedRevisionSchema, presentationIdSchema, slideIdSchema } from '../operation'
import { mutatePresentation } from '../presentation'
import { agentErr, type AgentResult } from '../types'

/** En innstilling slik en agent leser den; `waitMs` er alltid utfylt for `auto`. */
export interface SlideStartSettingView {
  kind: SlideStartKind
  waitMs?: number
}

export function slideStartSettingView(start: SlideStart): SlideStartSettingView {
  return start.kind === 'auto' ? { kind: 'auto', waitMs: slideStartWait(start) } : { kind: 'click' }
}

/** Slidens eget valg (`null` = følger presentasjonen), og det som gjelder. */
export interface SlideStartView {
  own: SlideStartSettingView | null
  effective: SlideStartSettingView
}

export function slideStartView(presentation: Presentation, slide: Slide): SlideStartView {
  return {
    own: slide.start ? slideStartSettingView(slide.start) : null,
    effective: slideStartSettingView(effectiveSlideStart(presentation, slide)),
  }
}

const SCOPES = ['deck', 'slide'] as const

export interface SetSlideStartView {
  presentationId: string
  scope: (typeof SCOPES)[number]
  slideId?: string
  /** Presentasjonens valg. */
  deck: SlideStartSettingView
  /** Slidens valg; mangler for `deck`. */
  slide?: SlideStartView
  revision: string
}

export const setSlideStartOperation = defineOperation({
  name: 'set_slide_start',
  summary:
    'Velg om slides begynner ved et trykk (standard) eller av seg selv når alt på siden før er ferdig: siste nøkkelbilde, og en video eller miniapp som er i gang. `scope: deck` gjelder alle slides uten eget valg, også referansesidene og QR-siden; `scope: slide` gjelder at denne ene sliden begynner av seg selv etter den forrige. `start: null` fjerner valget på nivået. Skal hele presentasjonen gå uten trykk, må også nøkkelbildene ha `start: auto` (edit_keyframes). Forsidens eget valg har ingen virkning. Velg automatisk bare når brukeren ber om det; ellers styrer den som presenterer, takten.',
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    scope: z.enum(SCOPES).describe('`deck` = hele presentasjonen, `slide` = én slide.'),
    slideId: slideIdSchema.optional().describe('Påkrevd for `slide`. Utelates for `deck`.'),
    start: z
      .strictObject({
        kind: z.enum(SLIDE_START_KINDS).describe('`click` venter på et trykk. `auto` begynner av seg selv.'),
        waitMs: z
          .number()
          .int()
          .min(0)
          .max(SLIDE_START_MAX_WAIT_MS)
          .optional()
          .describe(
            `Bare for auto: hvor lenge siden før står etter at alt på den er ferdig, 0–${SLIDE_START_MAX_WAIT_MS} ms. Utelatt gir ${SLIDE_START_DEFAULT_WAIT_MS} ms. Gi publikum tid til å lese siden.`,
          ),
      })
      .nullable()
      .describe('Innstillingen, eller null for å fjerne valget på dette nivået.'),
  }),
  run(context, input): Promise<AgentResult<SetSlideStartView>> {
    const { scope, slideId, start } = input
    if ((scope === 'slide') !== (slideId !== undefined)) {
      return Promise.resolve(
        agentErr(
          'INVALID_INPUT',
          scope === 'deck' ? 'slideId skal utelates når scope er deck.' : 'slideId er påkrevd når scope er slide.',
          { scope },
        ),
      )
    }
    return mutatePresentation(context, input, (presentation) => {
      const written =
        slideId === undefined ? setDeckSlideStart(presentation, start) : setSlideStart(presentation, slideId, start)
      if (!written.ok) return written
      const slide = slideId === undefined ? undefined : findSlide(written.value, slideId)
      return ok({
        presentation: written.value,
        value: {
          presentationId: written.value.id,
          scope,
          deck: slideStartSettingView(effectiveSlideStart(written.value)),
          ...(slide ? { slideId: slide.id, slide: slideStartView(written.value, slide) } : {}),
        },
      })
    })
  },
})

export const slideStartOperations = [setSlideStartOperation]
