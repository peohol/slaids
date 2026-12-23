/**
 * Video: hele videoslides og video i en sone (IMPLEMENTATION_PLAN.md § 26.1,
 * 1A.4, 1B og 3). De samme operasjonene for YouTube, Vimeo og Google Drive:
 * leverandøren finnes ut fra lenken, og svaret sier hvilken det ble. For
 * Google Drive kan ikke start, slutt, automatisk start eller lyd av velges;
 * `resolveVideoInput` avviser dem.
 *
 * En videoslide er en slide, så den flyttes, kopieres og slettes med de samme
 * operasjonene som alle andre slides, og den listes og inspiseres av
 * `get_presentation` og `inspect_slide`. Det som står her, er det bare video har:
 * å legge til en videoslide, å endre videoen på den, og å sette videoen i en
 * sone.
 *
 * Alle tre er tynne lag over domenet. Hva en innsendt beskrivelse betyr, avgjør
 * `resolveVideoInput`: et utelatt felt beholder verdien som står der, et
 * uttrykkelig tidspunkt vinner over et tidspunkt i lenken, og hele videoen
 * valideres før noe skrives. Kommandoene (`addVideoSlide`, `setVideoSlide`,
 * `setZoneVideo`) bestemmer resten – også at en sone med annet innhold avvises i
 * stedet for å bli tømt. Ingen av operasjonene kontakter leverandøren: lenken leses
 * som tekst, og «gyldig» betyr bare at den peker på én velformet video-id.
 */

import { z } from 'zod'
import { addVideoSlide, setVideoSlide, setZoneVideo, videoSlide } from '../../domain/commands'
import { videoOf } from '../../domain/content'
import { findLeaf } from '../../domain/layout'
import { findContentSlide, findVideoSlide } from '../../domain/presentation'
import { err, ok } from '../../domain/result'
import type { Presentation, VideoMedia } from '../../domain/types'
import {
  MAX_VIDEO_SECONDS,
  PLAYBACK_OPTION_PROVIDERS,
  VIDEO_LABEL_MAX_LENGTH,
  VIDEO_PROVIDERS,
  providerList,
  resolveVideoInput,
  type VideoInput,
} from '../../domain/video'
import {
  defineOperation,
  expectedRevisionSchema,
  nodeIdSchema,
  presentationIdSchema,
  slideIdSchema,
} from '../operation'
import { mutatePresentation, structuralOptions } from '../presentation'
import type { AgentResult } from '../types'
import { inspectVideo, type InspectedVideo, type VideoSlideSummary } from './deck'
import { addedSlideId, placement, type SlidePlacement } from './slides'

/* ------------------------------------------------------------------ *
 * Feltene, beskrevet én gang for alle tre operasjonene
 * ------------------------------------------------------------------ */

/** «YouTube, Vimeo eller Google Drive». */
const PROVIDERS = providerList(VIDEO_PROVIDERS, 'eller')

/** Hvilke leverandører et avspillingsvalg gjelder for, og hva som skjer ellers. */
const OPTION_ONLY = `Bare for ${providerList(PLAYBACK_OPTION_PROVIDERS, 'og')}; for andre leverandører avvises andre verdier enn standard med INVALID_VIDEO, og et bytte til en slik video setter valgene tilbake til standard.`

const linkSchema = z
  .string()
  .describe(
    `En vanlig delelenke til én video hos ${PROVIDERS}; leverandøren finnes ut fra lenken. ` +
      'YouTube: youtube.com/watch?v=…, youtu.be/…, youtube.com/shorts/…, youtube.com/live/… eller youtube.com/embed/…; et startpunkt (t= eller start=) og sluttpunkt (end=) i lenken brukes når tiden ikke er oppgitt uttrykkelig. ' +
      'Vimeo: vimeo.com/ID, vimeo.com/ID/NØKKEL for en unotert video, vimeo.com/channels/…/ID, vimeo.com/groups/…/videos/ID, vimeo.com/showcase/…/video/ID eller player.vimeo.com/video/ID?h=NØKKEL; delingsnøkkelen til en unotert video beholdes og lagres i presentasjonen, slik at alle som får presentasjonen kan lese den. Start og slutt leses fra fragmentet slik Vimeo deler dem (#t=1m30s, og for et utsnitt #t=1m30s&end=3m10s&share=copy). ' +
      'Google Drive: drive.google.com/file/d/ID/view (også /preview, /edit og /u/N/), drive.google.com/open?id=ID, drive.google.com/uc?id=ID, docs.google.com/file/d/ID eller drive.usercontent.google.com/download?id=ID; en resourcekey= i lenken beholdes og lagres i presentasjonen. Filen må være delt med «Alle med linken». Start, slutt, automatisk start og lyd kan ikke velges for Google Drive, og videoen spilles inne i Slaids bare på større skjermer (på telefon åpnes den i Google Drive). ' +
      'Spillelister, kanaler, profiler, søk, direktesendinger, Drive-mapper, Google-dokumenter og innebyggingskode avvises med INVALID_VIDEO.',
  )

const secondsSchema = z.number().int().min(0).max(MAX_VIDEO_SECONDS)

/** Feltene som beskriver selve videoen, utenom lenken. */
const videoFields = {
  label: z
    .string()
    .nullable()
    .optional()
    .describe(
      `Kort etikett som ren tekst på én linje, høyst ${VIDEO_LABEL_MAX_LENGTH} tegn. ` +
        '`null` eller tom tekst fjerner den, og da vises en standardtekst. Utelatt beholder etiketten som står der.',
    ),
  startSeconds: secondsSchema
    .optional()
    .describe(`Hvor avspillingen starter, i hele sekunder. Utelatt beholder starttiden, eller bruker lenkens. ${OPTION_ONLY}`),
  endSeconds: secondsSchema
    .nullable()
    .optional()
    .describe(
      `Hvor avspillingen stopper, i hele sekunder, og etter starttiden. \`null\` spiller til videoens slutt. Utelatt beholder sluttiden, eller bruker lenkens. ${OPTION_ONLY}`,
    ),
  autoplay: z
    .boolean()
    .optional()
    .describe(`Om videoen starter av seg selv når siden vises. Nettleseren kan likevel stoppe det. ${OPTION_ONLY}`),
  muted: z.boolean().optional().describe(`Om videoen starter uten lyd. ${OPTION_ONLY}`),
}

/** Bare feltene `resolveVideoInput` skal se, uten operasjonens egne felt. */
function videoInputOf(input: VideoInput): VideoInput {
  const fields: VideoInput = {}
  if (input.link !== undefined) fields.link = input.link
  if (input.label !== undefined) fields.label = input.label
  if (input.startSeconds !== undefined) fields.startSeconds = input.startSeconds
  if (input.endSeconds !== undefined) fields.endSeconds = input.endSeconds
  if (input.autoplay !== undefined) fields.autoplay = input.autoplay
  if (input.muted !== undefined) fields.muted = input.muted
  return fields
}

function hasVideoField(input: VideoInput): boolean {
  return Object.keys(videoInputOf(input)).length > 0
}

/** Det en agent får tilbake etter å ha skrevet en videoslide: hvor den er, og hva den viser. */
export interface VideoSlideView extends SlidePlacement, Omit<VideoSlideSummary, 'index' | 'transition' | 'start'> {}

function slideView(presentation: Presentation, slideId: string): VideoSlideView | null {
  const slide = findVideoSlide(presentation, slideId)
  if (!slide) return null
  return { ...placement(presentation, slideId), kind: 'video', video: inspectVideo(slide.video) }
}

/* ------------------------------------------------------------------ *
 * add_video_slide
 * ------------------------------------------------------------------ */

export const addVideoSlideOperation = defineOperation({
  name: 'add_video_slide',
  summary:
    `Legg til en videoslide: én video fra ${PROVIDERS} som fyller hele sliden. Lenken leses som tekst og kontrolleres ikke mot leverandøren; en lenke som ikke peker på nøyaktig én video avvises med INVALID_VIDEO, og ingenting legges til. Kan ikke være første slide.`,
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    index: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe('Posisjonen den skal settes inn på. Utelatt legger den sist.'),
    link: linkSchema,
    ...videoFields,
  }),
  run(context, input): Promise<AgentResult<VideoSlideView>> {
    return mutatePresentation(context, input, (presentation) => {
      const video = resolveVideoInput(null, videoInputOf(input))
      if (!video.ok) return video
      const added = addVideoSlide(presentation, {
        video: video.value,
        ...(input.index === undefined ? {} : { index: input.index }),
      })
      if (!added.ok) return added
      const slideId = addedSlideId(presentation, added.value)
      const view = slideId ? slideView(added.value, slideId) : null
      if (!view) return err('SLIDE_NOT_FOUND', 'Den nye sliden kunne ikke identifiseres.')
      return ok({ presentation: added.value, value: view })
    })
  },
})

/* ------------------------------------------------------------------ *
 * set_video_slide
 * ------------------------------------------------------------------ */

export const setVideoSlideOperation = defineOperation({
  name: 'set_video_slide',
  summary:
    'Endre videoen på en videoslide: bytt lenke, etikett, start- og sluttid eller avspillingsvalg. Felt som utelates, beholder verdien sin. Et tidspunkt i en ny lenke overstyrer aldri et tidspunkt som er oppgitt i samme kall, og tidene fra før følger bare med når lenken er den samme videoen. Alt valideres samlet; avvises kallet, står videoen uendret.',
  mutates: true,
  scopes: ['presentations:write'],
  input: z
    .strictObject({
      presentationId: presentationIdSchema,
      expectedRevision: expectedRevisionSchema,
      slideId: slideIdSchema,
      link: linkSchema.optional().describe('Ny lenke. Utelatt beholder videoen som står der.'),
      ...videoFields,
    })
    .refine(hasVideoField, { message: 'Oppgi minst ett felt som skal endres.' }),
  run(context, input): Promise<AgentResult<VideoSlideView>> {
    return mutatePresentation(context, input, (presentation) => {
      const found = videoSlide(presentation, input.slideId)
      if (!found.ok) return found
      const video = resolveVideoInput(found.value.video, videoInputOf(input))
      if (!video.ok) return video
      const changed = setVideoSlide(presentation, input.slideId, video.value)
      if (!changed.ok) return changed
      const view = slideView(changed.value, input.slideId)
      if (!view) return err('SLIDE_NOT_FOUND', 'Fant ikke sliden.')
      return ok({ presentation: changed.value, value: view })
    })
  },
})

/* ------------------------------------------------------------------ *
 * set_zone_video
 * ------------------------------------------------------------------ */

export interface ZoneVideoView {
  presentationId: string
  slideId: string
  nodeId: string
  /** Videoen sonen viser nå, eller `null` når den er en ufylt videoplass. */
  video: InspectedVideo | null
}

export const setZoneVideoOperation = defineOperation({
  name: 'set_zone_video',
  summary:
    `Sett eller endre videoen (${PROVIDERS}) i en sone. Virker på en tom sone, som da blir en videosone, og på en videosone, fylt eller ufylt. En sone med annet innhold avvises med TARGET_OCCUPIED – tøm den først med clear_zone, så havner innholdet i sandkassen. ` +
    'Felt som utelates, beholder verdien sin; et tidspunkt i en ny lenke overstyrer aldri et tidspunkt som er oppgitt i samme kall. ' +
    'Sonen må være minst 200 × 200 i designflaten, og fit-reglene gjelder som for annet innhold. `remove: true` tar videoen ut og lar sonen stå som en ufylt videoplass.',
  mutates: true,
  scopes: ['presentations:write'],
  input: z
    .strictObject({
      presentationId: presentationIdSchema,
      expectedRevision: expectedRevisionSchema,
      slideId: slideIdSchema,
      nodeId: nodeIdSchema,
      link: linkSchema
        .optional()
        .describe('Lenken. Påkrevd når sonen ikke har en video fra før; ellers beholder utelatt lenke videoen.'),
      ...videoFields,
      remove: z
        .boolean()
        .optional()
        .describe('Sett til true for å ta videoen ut av sonen. Kan ikke kombineres med andre videofelt.'),
    })
    .refine((input) => !(input.remove && hasVideoField(input)), {
      message: 'remove kan ikke kombineres med andre videofelt.',
    })
    .refine((input) => input.remove === true || hasVideoField(input), {
      message: 'Oppgi en lenke eller et felt som skal endres, eller remove: true.',
    }),
  run(context, input): Promise<AgentResult<ZoneVideoView>> {
    return mutatePresentation(context, input, (presentation) => {
      const target = { slideId: input.slideId, nodeId: input.nodeId, ...structuralOptions(context) }

      const slide = findContentSlide(presentation, input.slideId)
      const leaf = slide ? findLeaf(slide.root, input.nodeId) : null
      // En sone som ikke finnes eller har annet innhold, avvises av kommandoen
      // før videoen vurderes – så svaret sier hva som er galt med målet, ikke
      // at lenken mangler. Kallet med `null` skriver ingenting når det avvises.
      if (!leaf || (leaf.content !== null && leaf.content.kind !== 'video')) {
        const refused = setZoneVideo(presentation, { ...target, video: null })
        if (!refused.ok) return refused
      }

      let video: VideoMedia | null = null
      if (!input.remove) {
        const resolved = resolveVideoInput(videoOf(leaf?.content ?? null), videoInputOf(input))
        if (!resolved.ok) return resolved
        video = resolved.value
      }
      const changed = setZoneVideo(presentation, { ...target, video })
      if (!changed.ok) return changed
      return ok({
        presentation: changed.value,
        value: {
          presentationId: presentation.id,
          slideId: input.slideId,
          nodeId: input.nodeId,
          video: video ? inspectVideo(video) : null,
        },
      })
    })
  },
})

export const videoOperations = [addVideoSlideOperation, setVideoSlideOperation, setZoneVideoOperation]
