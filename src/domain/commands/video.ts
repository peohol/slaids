/**
 * Kommandoer for video i soner og som egne slides (IMPLEMENTATION_PLAN.md
 * § 26.1, 1A.1).
 *
 * Hver kommando validerer hele videoen før noe skrives (`domain/video.ts`), så
 * en avvist endring lar gammel referanse og gamle valg stå. En videoslide er en
 * slide, så flytting, sletting og kopiering går gjennom de vanlige
 * slidekommandoene; det som er særegent her, er videoen.
 *
 * En sone får bare video når den er tom, allerede er en videosone, eller ikke
 * har noe innhold som ville gått tapt. Annet innhold må tømmes uttrykkelig
 * først – en kommando som setter video skal aldri kaste tekst eller bilder.
 */

import { createVideo, videoOf } from '../content'
import { findLeaf, findNode } from '../layout'
import { createVideoSlide, findVideoSlide, withSlide } from '../presentation'
import { err, ok, type Result } from '../result'
import type { Presentation, VideoMedia, VideoSlide } from '../types'
import { cloneVideoMedia, sameVideoMedia, videoMediaRefusal } from '../video'
import { updateZoneContent, type ZoneContentTarget } from './content'
import { contentSlide, insertionIndex, withSlides } from './internal'
import { setZoneContent } from './layout'
import type { StructuralOptions } from './types'

/** Sliden et kall navngir, eller avvisningen som sier hvorfor den ikke er en videoslide. */
export function videoSlide(presentation: Presentation, slideId: string): Result<VideoSlide> {
  const found = findVideoSlide(presentation, slideId)
  if (found) return ok(found)
  return presentation.slides.some((slide) => slide.id === slideId)
    ? err('NOT_A_VIDEO_SLIDE', 'Sliden er ikke en videoslide.', { slideId })
    : err('SLIDE_NOT_FOUND', 'Fant ikke sliden.', { slideId })
}

/**
 * En ny videoslide. Den opprettes bare med en gyldig video, så det finnes
 * aldri en videoslide uten noe å spille av.
 */
export function addVideoSlide(
  presentation: Presentation,
  input: { video: VideoMedia; index?: number },
): Result<Presentation> {
  const at = insertionIndex(presentation, input.index, 'Ugyldig posisjon for ny videoslide.')
  if (!at.ok) return at
  if (at.value === 0) {
    return err('FIRST_SLIDE_MUST_BE_SECTION', 'Første slide må være en inndeling.')
  }
  const refusal = videoMediaRefusal(input.video)
  if (refusal) return refusal
  const slides = [...presentation.slides]
  slides.splice(at.value, 0, createVideoSlide(input.video))
  return withSlides(presentation, slides)
}

/** Bytt video eller avspillingsvalg på en videoslide. Samme verdi er ingen endring. */
export function setVideoSlide(
  presentation: Presentation,
  slideId: string,
  video: VideoMedia,
): Result<Presentation> {
  const found = videoSlide(presentation, slideId)
  if (!found.ok) return found
  const refusal = videoMediaRefusal(video)
  if (refusal) return refusal
  if (sameVideoMedia(found.value.video, video)) return ok(presentation)
  return ok(withSlide(presentation, { ...found.value, video: cloneVideoMedia(video) }))
}

/**
 * Sett, bytt eller fjern videoen i en sone.
 *
 * - En tom sone blir en videosone (med eller uten video). Den harde
 *   minstegrensen for video gjelder, som for alt nytt innhold i en sone.
 * - En videosone får ny video, eller blir ufylt med `video: null`.
 * - En sone med annet innhold avvises: innholdet må tømmes uttrykkelig først.
 */
export function setZoneVideo(
  presentation: Presentation,
  input: ZoneContentTarget & { video: VideoMedia | null },
): Result<Presentation> {
  if (input.video) {
    const refusal = videoMediaRefusal(input.video)
    if (refusal) return refusal
  }
  const video = input.video ? cloneVideoMedia(input.video) : null

  const found = contentSlide(presentation, input.slideId)
  if (!found.ok) return found
  const leaf = findLeaf(found.value.root, input.nodeId)
  if (!leaf) {
    return findNode(found.value.root, input.nodeId)
      ? err('NODE_NOT_LEAF', 'Delte soner kan ikke ha innhold direkte.')
      : err('NODE_NOT_FOUND', 'Fant ikke sonen.')
  }

  if (!leaf.content) {
    const placed = setZoneContent(presentation, { ...input, content: createVideo(video) })
    return placed.ok ? ok(placed.value.presentation) : placed
  }
  if (leaf.content.kind !== 'video') {
    return err(
      'TARGET_OCCUPIED',
      'Sonen har annet innhold. Tøm sonen først — innholdet havner i sandkassen.',
      { slideId: input.slideId, nodeId: input.nodeId, contentKind: leaf.content.kind },
    )
  }
  return updateZoneContent(presentation, input, (content) =>
    content.kind === 'video' && !sameVideoMedia(content.video, video)
      ? ok({ ...content, video })
      : ok(content),
  )
}

/** En video slik editoren peker på den: en videoslide, eller en sone på en innholdsslide. */
export type VideoTarget =
  | { kind: 'slide'; slideId: string }
  | { kind: 'zone'; slideId: string; nodeId: string }

/** Videoen som står der nå, eller `null` for en tom videosone eller et mål som ikke finnes. */
export function videoAt(presentation: Presentation, target: VideoTarget): VideoMedia | null {
  if (target.kind === 'slide') return findVideoSlide(presentation, target.slideId)?.video ?? null
  const slide = presentation.slides.find((candidate) => candidate.id === target.slideId)
  if (slide?.kind !== 'content') return null
  const content = findLeaf(slide.root, target.nodeId)?.content ?? null
  return videoOf(content)
}

/** Sett videoen der målet peker, med kommandoen som hører til målet. */
export function setVideoAt(
  presentation: Presentation,
  target: VideoTarget,
  video: VideoMedia,
  options: StructuralOptions = {},
): Result<Presentation> {
  return target.kind === 'slide'
    ? setVideoSlide(presentation, target.slideId, video)
    : setZoneVideo(presentation, { ...options, slideId: target.slideId, nodeId: target.nodeId, video })
}
