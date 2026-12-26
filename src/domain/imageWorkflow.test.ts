/**
 * Hvor bildearbeidet står, lest av det dekket kan se: en plan, og om sonene den
 * gjelder, holder filer. Feilen dette vokter mot, var en agent som skrev en plan
 * for åtte bilder, leste en tom `issues`-liste og meldte presentasjonen ferdig.
 */

import { describe, expect, it } from 'vitest'
import { registerAsset } from './commands/assets'
import { setContentKind, setImageAsset } from './commands/content'
import { completeImageDeposit } from './commands/imageDeposit'
import { syncImagePlaceholders } from './commands/imagePlan'
import { deleteSlide, setImageContext } from './commands/slides'
import { setImagePlan, type NewPlannedImage } from './imagePlanFixture'
import { createImage } from './content'
import { createLeaf, createSplit } from './layout'
import { createPresentation } from './presentation'
import { titleDoc } from './richdoc'
import { depositIsOpen, depositSlots } from './imageDeposit'
import { checkImagePlan, composeImageBrief, resolveImagePlan } from './imagePlan'
import {
  composeImageWorkflowStatus,
  IMAGE_WORKFLOW_COMPLETION_CRITERIA,
  IMAGE_WORKFLOW_FORBIDDEN_CLOSINGS,
} from './imageWorkflow'
import { validatePresentation } from './schema'
import { contentAt, sectionAt } from './testDecks'
import type { Presentation } from './types'

const CONTEXT =
  'Fotorealistiske rekonstruksjoner, naturlig dagslys, dempet jordfargepalett, ingen tekst i bildene.'

/**
 * Motifs that differ from each other, because the checks say so.
 *
 * A plan of eight variations on one sentence is `NEAR_DUPLICATE` eight times
 * over, and these tests are about the stages *after* the plan is sound.
 */
const MOTIFS: readonly string[] = [
  'Australopithecus afarensis i helfigur på en savanne.',
  'Homo erectus som slakter et dyr ved en elvebredd.',
  'Et neandertalerbarn foran en hulemaling i fakkellys.',
  'Et steinredskap holdt frem mellom to fingre.',
  'En gravlegging med røde okerpigmenter.',
  'Et landskap med innlandsis og tundravegetasjon.',
  'To jegere som bærer et spyd over skulderen.',
  'En leirboplass med røyk mellom skinntelt.',
]

/** A deck of `count` slides, each one full-slide picture zone. */
function deckOfPictures(count: number): {
  deck: Presentation
  zones: { slideId: string; nodeId: string }[]
} {
  const base = createPresentation({ title: 'Menneskets evolusjon' })
  const template = contentAt(base, 1)
  const slides = Array.from({ length: count }, (_, index) => {
    const leaf = createLeaf(createImage())
    return {
      ...template,
      id: `bildeslide-${index + 1}`,
      title: titleDoc(`Bilde ${index + 1}`),
      root: leaf,
    }
  })
  return {
    deck: { ...base, imageContext: CONTEXT, slides: [sectionAt(base, 0), ...slides] },
    zones: slides.map((slide) => ({ slideId: slide.id, nodeId: slide.root.id })),
  }
}

function entry(slideId: string, nodeId: string, subject: string): NewPlannedImage {
  return {
    slideId,
    nodeId,
    subject,
    composition: 'Motivet sentrert, rolig bakgrunn.',
    requirements: '',
    avoid: '',
  }
}

function planned(deck: Presentation, entries: NewPlannedImage[]): Presentation {
  const written = setImagePlan(deck, entries)
  if (!written.ok) throw new Error(written.error.message)
  return written.value
}

/** `count` planned pictures, none of them made yet. */
function awaiting(count: number): Presentation {
  const { deck, zones } = deckOfPictures(count)
  return planned(
    deck,
    zones.map((zone, index) => entry(zone.slideId, zone.nodeId, MOTIFS[index])),
  )
}

/** The same deck with the file for one entry deposited into its zone. */
function withFile(deck: Presentation, index: number, prefix = 'a'): Presentation {
  const image = resolveImagePlan(deck)[index]
  const id = `${prefix}${index + 1}`
  const registered = registerAsset(deck, {
    id,
    name: `${image.fileNameStem}.png`,
    mimeType: 'image/png',
    byteSize: 10,
    width: 1600,
    height: 900,
    isVector: false,
  })
  if (!registered.ok) throw new Error(registered.error.message)
  const filled = setImageAsset(registered.value, {
    slideId: image.slideId,
    nodeId: image.nodeId,
    assetId: id,
  })
  if (!filled.ok) throw new Error(filled.error.message)
  return filled.value
}

/** Every planned picture deposited at once, the way the dialog does it. */
function deposited(deck: Presentation): Presentation {
  let current = deck
  const placements = depositSlots(deck).map((slot, index) => {
    const id = `dep${index + 1}`
    const registered = registerAsset(current, {
      id,
      name: `${slot.index}.png`,
      mimeType: 'image/png',
      byteSize: 10,
      width: 1600,
      height: 900,
      isVector: false,
    })
    if (!registered.ok) throw new Error(registered.error.message)
    current = registered.value
    return { index: slot.index, assetId: id }
  })
  const done = completeImageDeposit(current, placements)
  if (!done.ok) throw new Error(done.error.message)
  return done.value
}

describe('en fersk bildeplan er ikke ferdig arbeid', () => {
  it('sier det, med dekkets egne tall', () => {
    const status = composeImageWorkflowStatus(awaiting(8))
    expect(status.stage).toBe('awaiting-images')
    expect(status.complete).toBe(false)
    expect(status.plannedImageCount).toBe(8)
    expect(status.awaitingFileCount).toBe(8)
    expect(status.depositedImageCount).toBe(0)
  })

  it('ber agenten lage og laste opp bildene selv, og aldri brukeren', () => {
    const status = composeImageWorkflowStatus(awaiting(8))
    const instructions = [status.nextAction, ...status.remainingSteps].join(' ')
    expect(instructions).toMatch(/ditt eget bildeverktøy/i)
    expect(instructions).toMatch(/last opp hvert bilde rett i sonen sin/i)
    expect(instructions).toMatch(/én selvstendig bildefil per motiv/i)
    expect(instructions).toMatch(/kontroller kvitteringen/i)
    expect(instructions).not.toMatch(/brukeren|seriebrief|deponer/i)
  })

  it('gir de samme stoppkriteriene som agentinstruksen er bygget av', () => {
    const status = composeImageWorkflowStatus(awaiting(2))
    // One definition of done, read from one place: two copies is how a
    // delivery comes to satisfy one of them.
    expect(status.completionCriteria).toBe(IMAGE_WORKFLOW_COMPLETION_CRITERIA)
    expect(status.forbiddenClosings).toBe(IMAGE_WORKFLOW_FORBIDDEN_CLOSINGS)
  })

  it('åpner deponeringen samtidig, så brukeren har et sted å legge filene', () => {
    const deck = awaiting(3)
    expect(deck.imageDeposit).toEqual({ status: 'pending', expectedCount: 3 })
    expect(depositSlots(deck).map((slot) => slot.index)).toEqual([1, 2, 3])
  })
})

describe('et dekk uten planlagte bilder', () => {
  it('har ingenting utestående, og sier det som en ferdig tilstand', () => {
    // A deck with no reserved picture zones at all: one with empty zones and
    // no plan is a deck that forgot to write one, and `checkImagePlan` says so.
    const status = composeImageWorkflowStatus(createPresentation({ title: 'Uten bilder' }))
    expect(status.stage).toBe('no-planned-images')
    expect(status.complete).toBe(true)
    expect(status.remainingSteps).toEqual([])
    expect(status.forbiddenClosings).toEqual([])
    expect(status.nextAction).toMatch(/planlegger ingen rasterbilder/i)
  })
})

describe('en plan med funn', () => {
  it('ber om reparasjonen først, og bildene etterpå', () => {
    const deck = awaiting(2)
    const stripped = setImageContext(deck, null)
    expect(stripped.ok).toBe(true)
    if (!stripped.ok) return
    expect(checkImagePlan(stripped.value).length).toBeGreaterThan(0)

    const status = composeImageWorkflowStatus(stripped.value)
    expect(status.stage).toBe('plan-needs-repair')
    expect(status.complete).toBe(false)
    expect(status.remainingSteps[0]).toMatch(/Rett det `issues` peker på/i)
    expect(status.remainingSteps.join(' ')).toMatch(/bildeverktøy/i)
  })

  it('ber ikke om bilder for en plan som ikke venter på noe', () => {
    const deck = deposited(awaiting(2))
    const broken = deleteSlide(deck, resolveImagePlan(deck)[0].slideId)
    expect(broken.ok).toBe(true)
    if (!broken.ok) return
    const status = composeImageWorkflowStatus(broken.value)
    expect(status.stage).toBe('plan-needs-repair')
    expect(status.awaitingFileCount).toBe(0)
    expect(status.remainingSteps).toHaveLength(1)
  })
})

describe('bildene er i dekket', () => {
  it('er den ene tilstanden som kan si ferdig', () => {
    const deck = deposited(awaiting(3))
    const status = composeImageWorkflowStatus(deck)
    expect(status.stage).toBe('images-in-deck')
    expect(status.complete).toBe(true)
    expect(status.depositedImageCount).toBe(3)
    expect(status.awaitingFileCount).toBe(0)
    expect(status.remainingSteps).toEqual([])
    expect(status.forbiddenClosings).toEqual([])
    expect(status.nextAction).toMatch(/Slaids kan ikke vurdere motivet/i)
  })

  it('kan ikke nås av noe et kall sier, bare av filer i sonene', () => {
    const deck = awaiting(3)
    // Nothing on the document claims a picture exists any more: the field that
    // used to carry an agent's own report is gone, and a stored document that
    // still has one is not a valid one.
    expect('generatedImages' in deck).toBe(false)
    expect(composeImageWorkflowStatus(deck).complete).toBe(false)
    expect(composeImageWorkflowStatus(deposited(deck)).complete).toBe(true)
  })

  it('validerer som en vanlig presentasjon i alle stadier', () => {
    for (const deck of [awaiting(2), withFile(awaiting(2), 0), deposited(awaiting(2))]) {
      const validated = validatePresentation(deck)
      expect(validated.ok, JSON.stringify(validated)).toBe(true)
    }
  })
})

describe('et dekk med noen av bildene på plass', () => {
  it('venter på resten, med planen som den er', () => {
    const deck = withFile(awaiting(3), 1)
    const status = composeImageWorkflowStatus(deck)
    expect(status.stage).toBe('awaiting-images')
    expect(status.plannedImageCount).toBe(3)
    expect(status.complete).toBe(false)
    expect(status.depositedImageCount).toBe(1)
    expect(status.awaitingFileCount).toBe(2)
    expect(status.nextAction).toMatch(/2 av 3 planlagte bilder gjenstår/)
  })

  it('bestiller og deponerer bare bildene som gjenstår, med numrene de hadde', () => {
    const deck = withFile(awaiting(3), 1)
    const synced = syncImagePlaceholders(deck)
    if (!synced.ok) throw new Error(synced.error.message)
    expect(synced.value.imageDeposit?.expectedCount).toBe(2)
    expect(depositSlots(synced.value).map((slot) => slot.index)).toEqual([1, 3])
    expect(depositIsOpen(synced.value)).toBe(true)

    const brief = composeImageBrief(synced.value) ?? ''
    expect(brief).toMatch(/^Lag nøyaktig 2 separate bilder/)
    expect(brief.match(/^BILDE .*$/gm)).toEqual(['BILDE 1', 'BILDE 3'])
    expect(brief).not.toContain(MOTIFS[1])
  })
})

describe('en sone som slutter å være en bildesone', () => {
  it('melder planen som ødelagt i stedet for å telle den ned', () => {
    const deck = awaiting(3)
    const image = resolveImagePlan(deck)[1]
    const converted = setContentKind(deck, {
      slideId: image.slideId,
      nodeId: image.nodeId,
      kind: 'untitled-card',
    })
    expect(converted.ok).toBe(true)
    if (!converted.ok) return
    const status = composeImageWorkflowStatus(converted.value)
    expect(status.stage).toBe('plan-needs-repair')
    expect(checkImagePlan(converted.value).map((issue) => issue.code)).toContain('ZONE_GONE')
  })
})

describe('to bildesoner på samme slide', () => {
  it('nummereres i dekkets rekkefølge, og deponeringen følger den', () => {
    const base = createPresentation({ title: 'To bilder' })
    const template = contentAt(base, 1)
    const left = createLeaf(createImage())
    const right = createLeaf(createImage())
    const slide = { ...template, root: createSplit('x', [1, 1], [left, right]) }
    const deck: Presentation = {
      ...base,
      imageContext: CONTEXT,
      slides: [sectionAt(base, 0), slide],
    }
    const written = planned(deck, [
      entry(slide.id, left.id, MOTIFS[0]),
      entry(slide.id, right.id, MOTIFS[1]),
    ])
    expect(resolveImagePlan(written).map((image) => image.number)).toEqual([1, 2])
    expect(composeImageWorkflowStatus(written).plannedImageCount).toBe(2)
    expect(depositSlots(written).map((slot) => slot.nodeId)).toEqual([left.id, right.id])
  })
})
