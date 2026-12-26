/**
 * Endrer dekkets bildeplan og holder bildedeponeringen i takt med den.
 *
 * Planen er arbeidsmateriale og vises aldri på en slide. En bildesone som venter,
 * er en vanlig tom bildesone, så ingen instruks til den som lager bildene kan bli
 * stående i presentasjonen.
 */

import { imagePanelOf } from '../content'
import { findLeaf } from '../layout'
import {
  plannedImagesRefusal,
  resolveImagePlan,
} from '../imagePlan'
import type { PlannedImageField } from '../constants'
import { newPlannedImageId } from '../ids'
import { withImagePlan, type PlannedImage } from '../plannedImages'
import { findContentSlide, touch } from '../presentation'
import { syncImageDeposit } from './imageDeposit'
import { err, ok, type Result } from '../result'
import type { Presentation } from '../types'
import { setImageReplacementWanted } from './content'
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
 * deponeringsnumrene i takt med et dekk som er flyttet på.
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
  return ok(syncImageDeposit(marked.value))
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
