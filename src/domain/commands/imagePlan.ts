/**
 * Writing the deck's picture plan, and keeping the placeholders in step with it.
 *
 * The plan itself is metadata — nothing on a slide depends on it — but one
 * thing on the slides does: the caption a waiting picture zone carries, which
 * says «Sett inn bilde 3 her» and has to mean the same 3 the brief does. That
 * is why writing the plan is a command rather than a field assignment. The
 * numbering is derived from deck order (`resolveImagePlan`), so the only way
 * the caption and the brief can agree is for the same call to produce both.
 *
 * Captions the author wrote are never touched. Only a caption Slaids itself
 * wrote — `isPlaceholderCaption` — is rewritten or taken away, which is the
 * same rule that lets a finished picture drop its placeholder when the file
 * lands in the zone (see `setImageAsset`).
 */

import { imagePanelOf } from '../content'
import { collectLeaves, findLeaf } from '../layout'
import {
  imageZoneKey,
  isPlaceholderCaption,
  placeholderCaption,
  plannedImagesRefusal,
  resolveImagePlan,
} from '../imagePlan'
import type { PlannedImageField } from '../constants'
import { newPlannedImageId } from '../ids'
import { withImagePlan, type PlannedImage } from '../plannedImages'
import { findContentSlide, touch } from '../presentation'
import { openImageDeposit } from './imageDeposit'
import { docToPlainText, titleDoc } from '../richdoc'
import { err, ok, type Result } from '../result'
import type { Presentation } from '../types'
import { setImageCaption, setImageReplacementWanted } from './content'
import type { StructuralOptions } from './types'

/**
 * Én endring i bildeplanen.
 *
 * Oppføringen er den med `id`, eller den som alt gjelder for sonen. Finnes ingen,
 * lages den. Bare feltene som er med, endres. `id` sammen med en sone knytter
 * oppføringen til den sonen i stedet for der den var.
 */
export interface PlannedImageChange extends Partial<Record<PlannedImageField, string>> {
  id?: string
  slideId?: string
  nodeId?: string
  /** `null` tar bildet ut av serien. */
  series?: string | null
  /** Om bildet som vises i sonen nå, skal byttes ut. */
  replace?: boolean
}

export interface UpdateImagePlanInput {
  changes?: readonly PlannedImageChange[]
  /** Oppføringer som skal ut av planen. Bildesonene og bildene i dem røres ikke. */
  removeIds?: readonly string[]
}

/**
 * Endre dekkets bildeplan: legg til, rett, flytt og fjern oppføringer.
 *
 * Alt i ett kall lagres samlet eller ikke i det hele tatt, og det kallet ikke
 * nevner, står som det sto. Et kall uten endringer er også gyldig: det bringer
 * plassholdertekstene og deponeringsnumrene i takt med et dekk som er flyttet på.
 *
 * Every zone named has to be a picture zone today. That is an argument error
 * rather than something `checkImagePlan` reports later, because an entry for a
 * text zone is not a deck with a problem in it — it is a call that meant a
 * different zone.
 */
export function updateImagePlan(
  presentation: Presentation,
  { changes = [], removeIds = [] }: UpdateImagePlanInput,
  options: StructuralOptions = {},
): Result<Presentation> {
  let plan = (presentation.imagePlan ?? []).filter((entry) => !removeIds.includes(entry.id))
  const touched = new Set<string>()
  const replacements = new Map<string, boolean>()

  for (const change of changes) {
    const zone = plannedZone(presentation, change)
    if (!zone.ok) return zone
    const contentId = zone.value
    const current = plan.find((entry) =>
      change.id === undefined ? contentId !== null && entry.contentId === contentId : entry.id === change.id,
    )
    if (!current && (change.id !== undefined || contentId === null)) {
      return change.id === undefined
        ? err('INVALID_ARGUMENT', 'En ny bildeoppføring må si hvilken bildesone den gjelder.')
        : err('INVALID_ARGUMENT', 'Bildeplanen har ingen oppføring med den id-en.', { imagePlanId: change.id })
    }
    const next = changedEntry(current, change, contentId)
    if (touched.has(next.id)) {
      return err('INVALID_ARGUMENT', 'To endringer i kallet gjelder den samme bildeoppføringen.', {
        imagePlanId: next.id,
      })
    }
    touched.add(next.id)
    if (change.replace !== undefined) replacements.set(next.id, change.replace)
    plan = current ? plan.map((entry) => (entry === current ? next : entry)) : [...plan, next]
  }

  const refusal = plannedImagesRefusal(plan)
  if (refusal) return err('INVALID_ARGUMENT', refusal)

  // Merket for utskifting ville ingen se igjen når oppføringen er borte.
  const unmarked = markReplacements(
    presentation,
    new Map(
      resolveImagePlan(presentation)
        .filter((image) => image.status === 'replace' && removeIds.includes(image.plan.id))
        .map((image) => [image.plan.id, false]),
    ),
    options,
  )
  if (!unmarked.ok) return unmarked

  const same = JSON.stringify(presentation.imagePlan ?? []) === JSON.stringify(plan)
  const written = same ? unmarked.value : touch(withImagePlan(unmarked.value, plan))
  const marked = markReplacements(written, replacements, options)
  if (!marked.ok) return marked
  // A call that changed nothing writes nothing — the same contract
  // `setImageContext` keeps, and what stops a re-read of the current plan from
  // moving `updatedAt` under an editor that is autosaving.
  return syncImagePlaceholders(marked.value, options)
}

/** Innholdet i sonen endringen navngir, eller `null` når den ikke navngir noen. */
function plannedZone(
  presentation: Presentation,
  { slideId, nodeId }: PlannedImageChange,
): Result<string | null> {
  if (slideId === undefined && nodeId === undefined) return ok(null)
  if (slideId === undefined || nodeId === undefined) {
    return err('INVALID_ARGUMENT', 'En bildesone må oppgis med både slide og sone.')
  }
  const slide = findContentSlide(presentation, slideId)
  if (!slide) {
    return err('SLIDE_NOT_FOUND', 'Bildeplanen peker på en slide som ikke har soner.', { slideId })
  }
  const leaf = findLeaf(slide.root, nodeId)
  if (!leaf) {
    return err('NODE_NOT_FOUND', 'Bildeplanen peker på en sone som ikke finnes.', { slideId, nodeId })
  }
  if (!leaf.content || !imagePanelOf(leaf.content)) {
    return err(
      'INVALID_CONTENT',
      'En bildeoppføring må peke på en bildesone. Sett innholdstypen til `image` eller `titled-image-card` først.',
      { slideId, nodeId },
    )
  }
  return ok(leaf.content.id)
}

function changedEntry(
  current: PlannedImage | undefined,
  change: PlannedImageChange,
  contentId: string | null,
): PlannedImage {
  const series = change.series === undefined ? current?.series : change.series?.trim()
  return {
    id: current?.id ?? newPlannedImageId(),
    contentId: contentId ?? current?.contentId ?? null,
    ...(series ? { series } : {}),
    subject: change.subject ?? current?.subject ?? '',
    composition: change.composition ?? current?.composition ?? '',
    requirements: change.requirements ?? current?.requirements ?? '',
    avoid: change.avoid ?? current?.avoid ?? '',
  }
}

function markReplacements(
  presentation: Presentation,
  replacements: ReadonlyMap<string, boolean>,
  options: StructuralOptions,
): Result<Presentation> {
  if (replacements.size === 0) return ok(presentation)
  const images = new Map(resolveImagePlan(presentation).map((image) => [image.plan.id, image]))
  let current = presentation
  for (const [id, wanted] of replacements) {
    const image = images.get(id)
    if (!image) {
      return err('INVALID_ARGUMENT', 'Bildet har ingen bildesone på en slide, så det kan ikke byttes ut.', {
        imagePlanId: id,
      })
    }
    const { slideId, nodeId } = image
    const marked = setImageReplacementWanted(current, { slideId, nodeId, wanted, ...options })
    if (!marked.ok) return marked
    current = marked.value
  }
  return ok(current)
}

/**
 * Bring every picture zone's placeholder caption in line with the plan.
 *
 * Three cases, and the third is the one that makes the other two safe:
 *
 *  - a planned zone with no file gets `Sett inn bilde N her`;
 *  - a zone that is no longer planned, or has its file, loses a placeholder;
 *  - a caption the author wrote is left exactly as it is, in both directions.
 *
 * `setImageAsset` applies the same reasoning to one zone when a file lands in
 * it, through the same `isPlaceholderCaption` test — so there is one definition
 * of «a caption Slaids may take back», and two places that honour it.
 *
 * Exported as the repair for `PLACEHOLDER_STALE`. The numbering is deck order,
 * and the deck keeps moving after a plan is written — a slide dragged in the
 * filmstrip renumbers the brief while the captions keep saying what they said.
 * Re-stamping inside every command that can move a slide or a zone would be a
 * rule a dozen call sites have to remember; this is one idempotent call that
 * brings any deck back into line, and `checkImagePlan` is what notices it is
 * needed.
 */
export function syncImagePlaceholders(
  presentation: Presentation,
  options: StructuralOptions = {},
): Result<Presentation> {
  const wanted = new Map<string, string>()
  for (const image of resolveImagePlan(presentation)) {
    if (image.status !== 'missing') continue
    wanted.set(imageZoneKey(image.slideId, image.nodeId), placeholderCaption(image.number))
  }

  let current = presentation
  let changed = false
  for (const slide of presentation.slides) {
    if (slide.kind !== 'content') continue
    for (const leaf of collectLeaves(slide.root)) {
      const panel = leaf.content ? imagePanelOf(leaf.content) : null
      if (!panel) continue
      const caption = panel.caption
      const existing = caption ? docToPlainText(caption.doc).trim() : ''
      const target = wanted.get(imageZoneKey(slide.id, leaf.id))
      const ours = caption !== null && isPlaceholderCaption(existing)

      if (target !== undefined) {
        // A caption somebody wrote wins: they said something about this picture
        // that a placeholder would throw away.
        if (caption && !ours) continue
        if (ours && existing === target) continue
        const written = setImageCaption(current, {
          slideId: slide.id,
          nodeId: leaf.id,
          doc: titleDoc(target),
          ...options,
        })
        if (!written.ok) return written
        current = written.value
        changed = true
      } else if (ours) {
        const written = setImageCaption(current, {
          slideId: slide.id,
          nodeId: leaf.id,
          remove: true,
          ...options,
        })
        if (!written.ok) return written
        current = written.value
        changed = true
      }
    }
  }

  /*
   * The deposit numbers are stamped from the same pass, and that is the whole
   * reason they can be trusted: «Sett inn bilde 3 her», «BILDE 3 AV 7» in the
   * brief and the file called `3.png` are one numbering, written once. A deck
   * whose deposit is already completed or abandoned is left alone — see
   * `openImageDeposit`.
   */
  const stamped = openImageDeposit(current)

  // `setImageCaption` touches the document on every write it makes, so a
  // changed deck is already saved. An unchanged one comes back identical, and
  // the caller decides whether anything else it did is worth a save.
  if (stamped !== current) return ok(changed ? stamped : touch(stamped))
  return ok(changed ? current : presentation)
}
