// @vitest-environment jsdom
/**
 * Nøkkelbildene gjennom alle veiene et dokument leses og skrives (§ 24.2 L):
 * lagring, sikkerhetskopi, nødkopi og parkering, også for et dokument lagret med
 * presentasjonstrinn før v33. Deling testes i `domain/schemaV32.test.ts` og
 * `domain/schemaV33.test.ts`.
 */

import { strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { moveSlideToSandbox, restoreSandboxSlide } from '../domain/commands'
import { keyframeTestDeck, testSlideOf, withLegacySteps } from '../domain/keyframes/testSlide'
import { reconcileKeyframes } from '../domain/keyframes/integrity'
import type { Keyframe, KeyframePreset } from '../domain/keyframes/types'
import { presentationRevision } from '../domain/revision'
import type { Presentation } from '../domain/types'
import { exportSlaidsArchive, importSlaidsArchive } from '../persistence/backup'
import { SlaidsDatabase } from '../persistence/db'
import { DexieSlaidsRepository } from '../persistence/dexieRepository'
import { resetRecoveryCopies, writeRecoveryCopy } from '../persistence/recoveryCopy'
import { findRecoveryCopy } from './recovery'

const database = new SlaidsDatabase('slaids-keyframe-paths')
const repository = new DexieSlaidsRepository(database)

const PRESETS: KeyframePreset[] = [{ id: 'p1', name: 'Dempet', elementClass: 'object', values: { opacity: 0.35 } }]

function animatedDeck(): { deck: Presentation; keyframes: Keyframe[] } {
  const made = keyframeTestDeck()
  const keyframes: Keyframe[] = [
    { id: 'k1', elements: { [made.group.id]: { opacity: 0.35, x: 'left' } } },
    { id: 'k2', entry: { start: 'auto', waitMs: 200 }, elements: { [`${made.a.id}#title`]: { panel: 'down' } } },
  ]
  const slides = [made.deck.slides[0], { ...made.slide, keyframes }] as Presentation['slides']
  return { deck: { ...made.deck, slides, keyframePresets: PRESETS }, keyframes }
}

/** Et dokument lagret med trinn, og nøkkelbildene det skal leses med. */
function legacyDeck(): { stored: Presentation; keyframes: Keyframe[] } {
  const { deck, slide, a } = keyframeTestDeck()
  return {
    stored: { ...deck, schemaVersion: 32, slides: [deck.slides[0], withLegacySteps(slide, a.id)] } as Presentation,
    keyframes: [{ id: `${slide.id}#start`, elements: { [a.id]: { opacity: 0 } } }, { id: 's1', entry: { durationMs: 150 } }],
  }
}

afterEach(async () => {
  await database.presentations.clear()
  await resetRecoveryCopies()
})

it('overlever lagring, og en sikkerhetskopi som leses inn igjen', async () => {
  const { deck, keyframes } = animatedDeck()
  await repository.savePresentation(deck)
  expect(testSlideOf(await repository.loadPresentation(deck.id)).keyframes).toEqual(keyframes)

  const file = await exportSlaidsArchive(repository, { presentationIds: [deck.id] })
  await database.presentations.clear()
  const report = await importSlaidsArchive(repository, file)
  expect(report.errors).toEqual([])
  const imported = await repository.loadPresentation(report.importedPresentations[0])
  expect(testSlideOf(imported).keyframes).toEqual(keyframes)
  expect(imported?.keyframePresets).toEqual(PRESETS)
})

it('står i nødkopien', async () => {
  const { deck, keyframes } = animatedDeck()
  const stored = { ...deck, title: 'Lagret' }
  await writeRecoveryCopy({
    owner: 'bruker',
    presentationId: deck.id,
    writer: 'fane',
    document: deck,
    baseRevision: presentationRevision(stored),
    writtenAt: '2026-12-22T12:00:00.000Z',
  })
  expect(testSlideOf((await findRecoveryCopy('bruker', stored))!.copy.document).keyframes).toEqual(keyframes)
})

it('følger en slide til sandkassen og tilbake', () => {
  const { deck, keyframes } = animatedDeck()
  const parked = moveSlideToSandbox(deck, deck.slides[1].id)
  if (!parked.ok) throw new Error(parked.error.message)
  const stored = reconcileKeyframes(deck, parked.value)
  expect(stored.sandboxSlides?.[0].keyframes).toEqual(keyframes)
  const restored = restoreSandboxSlide(stored, { slideId: deck.slides[1].id })
  if (!restored.ok) throw new Error(restored.error.message)
  expect(testSlideOf(reconcileKeyframes(stored, restored.value)).keyframes).toEqual(keyframes)
})

it('gjør om trinnene i et lagret dokument og i en eldre sikkerhetskopi', async () => {
  const { stored, keyframes } = legacyDeck()
  await repository.savePresentation(stored)
  const read = await repository.loadPresentation(stored.id)
  expect(testSlideOf(read).keyframes).toEqual(keyframes)

  // Kopien slik den ble tatt før overgangen: dagens arkiv med det gamle dokumentet i.
  const entries = unzipSync(new Uint8Array(await (await exportSlaidsArchive(repository, { presentationIds: [stored.id] })).arrayBuffer()))
  entries[`presentations/${stored.id}.json`] = strToU8(JSON.stringify(stored))
  await database.presentations.clear()
  const report = await importSlaidsArchive(repository, new Blob([zipSync(entries) as unknown as BlobPart]))
  expect(report.errors).toEqual([])
  expect(testSlideOf(await repository.loadPresentation(report.importedPresentations[0])).keyframes).toEqual(keyframes)
})

it('gjør om trinnene i en nødkopi skrevet før overgangen', async () => {
  const { stored, keyframes } = legacyDeck()
  await writeRecoveryCopy({
    owner: 'bruker',
    presentationId: stored.id,
    writer: 'fane',
    document: { ...stored, title: 'Ulagret' },
    baseRevision: presentationRevision(stored),
    writtenAt: '2026-12-22T12:00:00.000Z',
  })
  await repository.savePresentation(stored)
  const finding = await findRecoveryCopy('bruker', await repository.loadPresentation(stored.id))
  expect(testSlideOf(finding!.copy.document).keyframes).toEqual(keyframes)
})
