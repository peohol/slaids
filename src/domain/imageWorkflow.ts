/**
 * Hvor bildearbeidet i dekket står, og dermed om det er ferdig.
 *
 * `imagePlan.ts` sier hvilke bilder som skal lages. Denne modulen svarer på det
 * planen ikke kan svare på alene: **gjenstår det noe?**
 *
 * Den finnes fordi en agent skrev planen, leste et svar med tom `issues`-liste og
 * meldte presentasjonen ferdig uten bilder. Reglene forbød det allerede. Det som
 * manglet, var et faktum i svaret.
 *
 * Slaids er aldri med når et bilde lages. Det eneste dekket kan se, er at en
 * bildesone holder en fil, og alt her er avledet av det og av planen. Ingen
 * påstand om at et bilde er laget, lagres.
 */

import { checkImagePlan, imageIsAwaited, resolveImagePlan } from './imagePlan'
import type { Presentation } from './types'

/**
 * Hvor bildearbeidet står. To av stadiene er ferdige: `no-planned-images`, der
 * det ikke er noe å lage, og `images-in-deck`, der hvert planlagte bilde er på
 * plass. Ingen av dem kan påstås; de leses av dekket.
 */
export type ImageWorkflowStage =
  | 'no-planned-images'
  | 'plan-needs-repair'
  | 'awaiting-images'
  | 'images-in-deck'

/** How far the deck's raster flow has got, derived rather than remembered. */
export interface ImageWorkflowStatus {
  stage: ImageWorkflowStage
  /** Om bildene dekket planlegger, faktisk ligger i det. */
  complete: boolean
  plannedImageCount: number
  /** Planned entries whose picture is in place. */
  depositedImageCount: number
  /** Planned entries that wait for a picture, or for a new one. */
  awaitingFileCount: number
  /** What happens next, named as an action rather than as a state. */
  nextAction: string
  /** What is left to do, in order. Empty når alle bildene er på plass. */
  remainingSteps: readonly string[]
  /** Everything that has to be true before the task may be called finished. */
  completionCriteria: readonly string[]
  /** Endings that are wrong at *this* stage. Empty where nothing is outstanding. */
  forbiddenClosings: readonly string[]
}

/**
 * Hva ferdig betyr for et dekk med planlagte bilder.
 *
 * Eksportert fordi de samme linjene er agentens stående instruks og dette
 * dekkets egen status. To utgaver av hva ferdig er, ville latt en leveranse
 * oppfylle bare den ene.
 */
export const IMAGE_WORKFLOW_COMPLETION_CRITERIA: readonly string[] = [
  'Innhold, citations, validering og reparasjoner er ferdige, og kontrollene i `issues` er tomme.',
  'Hvert planlagte bilde er laget, lastet opp og på plass i sin sone, så `complete` er true.',
  'Bildene er kontrollert både som filer og på de gjengitte slidene, og det som var feil, er rettet.',
  'Hvis et avbrudd hindrer resten: de ferdige bildene ligger i dekket, og brukeren har fått vite kort hva som er ferdig og hva som mangler.',
]

/** Avslutningene som er gale så lenge planlagte bilder mangler. */
export const IMAGE_WORKFLOW_FORBIDDEN_CLOSINGS: readonly string[] = [
  'Ikke meld presentasjonen ferdig mens planlagte bilder mangler. Si i så fall hvilke som mangler, og hvorfor.',
  'Ikke avslutt med at bildeplanen er klar. Planen er et arbeidsgrunnlag, ikke leveransen.',
  'Ikke be brukeren kopiere bildeprompter, laste filer ned eller opp, eller bekrefte hver pulje.',
  'Ikke gi brukeren en bildebestilling i stedet for bildene uten at brukeren har bedt om den, eller klienten ikke kan lage eller overføre bilder.',
  'Ikke si at et bilde er på plass før kvitteringen sier `placed: true`.',
]

/** Det agenten gjør til bildene er på plass, i rekkefølge. */
const PRODUCTION_STEPS: readonly string[] = [
  'Les bildene som gjenstår, og grupper dem som naturlig hører sammen, i puljer.',
  'Lag en pulje med ditt eget bildeverktøy: én selvstendig bildefil per motiv, i sonens aspect ratio og med den felles bildekonteksten.',
  'Se på hvert bilde, og lag bare de som ikke holder, på nytt.',
  'Last opp hvert bilde rett i sonen sin, og kontroller kvitteringen.',
  'Fortsett med neste pulje til ingen gjenstår. Se deretter på de gjengitte slidene, og juster utsnitt der noe viktig er kuttet.',
]

/**
 * The deck's raster flow, as a state rather than as a recollection.
 *
 * Total: every deck has one, including a deck that plans no pictures, because
 * «nothing to do here» is an answer an agent needs as much as a count of four.
 *
 * Rekkefølgen på grenene er designet. Planens egne kontroller kommer først, så et
 * dekk med ventende bildesoner og ingen plan ikke kan se ut som en leveranse.
 */
export function composeImageWorkflowStatus(presentation: Presentation): ImageWorkflowStatus {
  const images = resolveImagePlan(presentation)
  const deposited = images.filter((image) => !imageIsAwaited(image)).length
  const counts = {
    plannedImageCount: images.length,
    depositedImageCount: deposited,
    awaitingFileCount: images.length - deposited,
  }
  const status = (
    stage: ImageWorkflowStage,
    complete: boolean,
    nextAction: string,
    remainingSteps: readonly string[] = [],
    forbiddenClosings: readonly string[] = IMAGE_WORKFLOW_FORBIDDEN_CLOSINGS,
  ): ImageWorkflowStatus => ({
    stage,
    complete,
    ...counts,
    nextAction,
    remainingSteps,
    completionCriteria: IMAGE_WORKFLOW_COMPLETION_CRITERIA,
    forbiddenClosings,
  })

  if (checkImagePlan(presentation).length > 0) {
    return status(
      'plan-needs-repair',
      false,
      'Rett først det `issues` peker på i bildeplanen, og lag deretter bildene som gjenstår i den samme arbeidsøkten.',
      [
        'Rett det `issues` peker på i bildeplanen. Send bare oppføringene som skal endres.',
        ...(counts.awaitingFileCount > 0 ? PRODUCTION_STEPS : []),
      ],
    )
  }

  if (images.length === 0) {
    return status(
      'no-planned-images',
      true,
      'Dekket planlegger ingen rasterbilder, så ingen bilder gjenstår. Forutsetter bestillingen bilder, er det bildeplanen som mangler.',
      [],
      [],
    )
  }

  if (deposited === images.length) {
    return status(
      'images-in-deck',
      true,
      `Alle ${images.length} planlagte bilder er på plass. Slaids kan ikke vurdere motivet: har du ikke alt sett på bildene og de gjengitte slidene, gjør det nå.`,
      [],
      [],
    )
  }

  return status(
    'awaiting-images',
    false,
    `Bildeplanen er i orden, og ${counts.awaitingFileCount} av ${images.length} planlagte bilder gjenstår. Lag dem med ditt eget bildeverktøy i denne samtalen, last opp hvert bilde rett i sonen sin, og kontroller resultatet. Presentasjonen er ikke ferdig før de er på plass.`,
    PRODUCTION_STEPS,
  )
}
