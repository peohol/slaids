/**
 * Oppføringene i bildeplanen, og hvordan de følger bildesonene sine.
 *
 * En oppføring peker på **innholdet** i bildesonen, ikke på sliden og sonen.
 * Innholdets id følger med når en slide flyttes, når innholdet dras til en annen
 * sone, når det parkeres i sandkassen og når sonen bytter bildetype. Hvor bildet
 * står nå, leses av dekket hver gang (`resolveImagePlan`), så planen aldri kan
 * peke på et annet sted enn der bildet er.
 *
 * Resten av det en leser vil vite om et bilde, utledes på samme måte: om filen
 * er på plass, hvilken fil det er, og om sonen finnes. Det eneste valget som
 * ikke kan utledes, er at et bilde som står der, skal byttes ut. Det står på
 * selve bildepanelet (`ImagePanel.replacementWanted`) og forsvinner når en annen
 * fil settes inn, uansett hvem som gjør det.
 *
 * Holdt atskilt fra `imagePlan.ts`, som måler soner og setter sammen tekster, så
 * kommandoene som kopierer slides og soner, slipper å dra med seg geometrien.
 */

import { MAX_PLANNED_IMAGES } from './constants'
import { newPlannedImageId } from './ids'
import type { Presentation } from './types'

export interface PlannedImage {
  /** Fast gjennom hele presentasjonens levetid, også når bildet flyttes eller byttes. */
  id: string
  /** Id-en til innholdet i bildesonen. `null` når oppføringen aldri har hatt en gyldig sone. */
  contentId: string | null
  /** Navnet på serien bildet hører til. Bilder med samme navn er en serie. */
  series?: string
  /** What the picture shows. Required: the one field that must differ between pictures. */
  subject: string
  /** Framing, crop, camera angle, necessary negative space. Required. */
  composition: string
  /** What has to be depicted correctly for the picture to be usable. */
  requirements: string
  /** What must not appear in *this* picture. Never the deck's shared context. */
  avoid: string
}

/** Dokumentet med denne planen. En tom plan lagres som ingen plan. */
export function withImagePlan(presentation: Presentation, plan: readonly PlannedImage[]): Presentation {
  if (plan.length > 0) return { ...presentation, imagePlan: [...plan] }
  if (!('imagePlan' in presentation)) return presentation
  const { imagePlan: _removed, ...rest } = presentation
  return rest as Presentation
}

/**
 * Gi kopiert innhold sin egen oppføring, med samme beskrivelse som originalen.
 *
 * `ids` går fra originalens id-er til kopienes, slik `cloneContentWithNewIds`
 * fyller den. Kopien er et eget bilde fra da av: å endre, bytte eller fjerne den
 * ene rører ikke den andre. Er planen full, står kopien uten oppføring.
 */
export function withCopiedPlanEntries(
  presentation: Presentation,
  ids: ReadonlyMap<string, string>,
): Presentation {
  const plan = presentation.imagePlan
  if (!plan) return presentation
  const copies = plan.flatMap((entry) => {
    const contentId = entry.contentId === null ? undefined : ids.get(entry.contentId)
    return contentId ? [{ ...entry, id: newPlannedImageId(), contentId }] : []
  })
  if (copies.length === 0) return presentation
  return withImagePlan(presentation, [...plan, ...copies].slice(0, MAX_PLANNED_IMAGES))
}

/** La oppføringen følge med når nytt bildeinnhold tar plassen til det gamle i samme sone. */
export function withPlanEntryMoved(
  presentation: Presentation,
  fromContentId: string,
  toContentId: string,
): Presentation {
  const plan = presentation.imagePlan
  if (!plan?.some((entry) => entry.contentId === fromContentId)) return presentation
  // Har det nye innholdet en egen oppføring, er det den som gjelder for sonen.
  if (plan.some((entry) => entry.contentId === toContentId)) return presentation
  return withImagePlan(
    presentation,
    plan.map((entry) => (entry.contentId === fromContentId ? { ...entry, contentId: toContentId } : entry)),
  )
}
