/**
 * Overganger og presentasjonstrinn i presentasjonsmodus (`IMPLEMENTATION_PLAN.md`
 * § 24.1), prøvd på testpresentasjonen i `stepsDeck.ts`.
 *
 * Forventningene er skrevet ut for hånd fra reglene, ikke regnet ut av
 * domenefunksjonen, så testen prøver både domenet og spilleren. Testkrokene
 * er de i § 24.1 K. Den offentlige visningen spilles med de samme
 * forventningene i `presentation-steps-share-auth.spec.ts`.
 */

import { expect, test, type Page } from './fixtures'
import { backToLibrary, chooseSlideAction, motionSettled, stage, watchForErrors, zoneRects } from './helpers'
import { downloadPdf, pdfImages, routeExportFonts } from './pdfDownload'
import { openImportedDeck } from './deckArchive'
import { areaOf, difference, expectMoving, visible } from './meshMotion'
import {
  EXPECTED_TRANSITION_INTO,
  STEPS_DECK_FILES,
  STEPS_DECK_PAGES,
  buildStepsDeck,
  drawnStates,
  expectedPositions,
  type StepsDeck,
} from './stepsDeck'
import {
  TRANSITION_FRACTIONS,
  expectPosition,
  frozenTransition,
  leavingNow,
  leavingSnapshot,
  playerSettled,
  presentView,
  readPosition,
  readStepStates,
  recordMotion,
  slideZoneRects,
} from './stepsPlayer'
import { serveVideoHost } from './videoHost'
import { createUntitledCard } from '../src/domain/content'
import { collectLeaves, createLeaf, createSplit } from '../src/domain/layout'
import { createPresentation, createSlide } from '../src/domain/presentation'

const P = STEPS_DECK_PAGES

/** Importer testpresentasjonen og start visningen på forsiden. */
async function presentStepsDeck(page: Page, built: StepsDeck = buildStepsDeck()): Promise<StepsDeck> {
  await serveVideoHost(page.context())
  await openImportedDeck(page, built.deck, 'trinn.slaids', STEPS_DECK_FILES)
  await expect(stage(page)).toBeVisible()
  await page.getByTestId('filmstrip-item').first().getByTestId('filmstrip-thumb').click()
  await page.getByTestId('present').click()
  await expect(presentView(page)).toHaveAttribute('data-page', '1')
  await playerSettled(page)
  return built
}

/** Gå til en bestemt side i trinn 0 med piltastene fra forsiden. */
async function goToPage(page: Page, built: StepsDeck, target: number): Promise<void> {
  await page.keyboard.press('Home')
  for (const position of expectedPositions(built)) {
    if (position.page === target && position.step === 0) break
    await page.keyboard.press('ArrowRight')
    await playerSettled(page)
  }
  await expect(presentView(page)).toHaveAttribute('data-page', String(target))
  await expect(presentView(page)).toHaveAttribute('data-step', '0')
}

test.describe('presentasjonstrinn i presentasjonsmodus', () => {
  test('fremover og bakover gir riktig side, trinn og tilstand for hvert element', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const guard = watchForErrors(page)
    const built = await presentStepsDeck(page)
    const positions = expectedPositions(built)
    await expect(presentView(page)).toHaveAttribute('data-page-count', String(P.references))

    // Fremover med alle måtene en foredragsholder blar på: piltast, mellomrom,
    // fjernkontrollens PageDown og et klikk med mus.
    const forward = ['ArrowRight', ' ', 'PageDown', 'click'] as const
    await expectPosition(page, built, positions[0], 'start')
    for (let i = 1; i < positions.length; i++) {
      const how = forward[i % forward.length]
      if (how === 'click') await presentView(page).click({ position: { x: 5, y: 5 } })
      else await page.keyboard.press(how)
      await expectPosition(page, built, positions[i], `fremover med ${how}`)
    }

    // Bakover: nøyaktig den omvendte rekkefølgen, fra en sides utgangstilstand
    // til forrige sides siste trinn.
    for (let i = positions.length - 2; i >= 0; i--) {
      await page.keyboard.press(i % 2 ? 'ArrowLeft' : 'PageUp')
      await expectPosition(page, built, positions[i], 'bakover')
    }
    expect(guard.errors).toEqual([])
  })

  test('Home, End og direkte navigasjon går til utgangstilstand eller siste trinn, uten overgang', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const built = await presentStepsDeck(page)
    const positions = expectedPositions(built)
    const stop = await recordMotion(page)
    await page.keyboard.press('End')
    await expectPosition(page, built, positions.at(-1)!, 'End')
    await page.keyboard.press('Home')
    await expectPosition(page, built, positions[0], 'Home')
    const record = await stop()
    expect(record.transitions, 'Home og End er momentane').toEqual([])

    // Escape midt i en animasjon avslutter og gir tilbake siste viste slide.
    await goToPage(page, built, P.nested)
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('editor')).toBeVisible()
    await expect(page.getByTestId('filmstrip-item').nth(P.nested - 1)).toHaveClass(/filmstrip__item--active/)
  })

  test('raske, gjentatte trykk lander på riktig side og trinn, og ingen animasjon blir stående', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const built = await presentStepsDeck(page)
    const positions = expectedPositions(built)
    /** Vent til alt har landet, og gi plassen i sekvensen etter å ha holdt hele tilstanden mot den. */
    const landed = async (where: string): Promise<number> => {
      await playerSettled(page)
      const { page: at, step } = await readPosition(page, built)
      const index = positions.findIndex((position) => position.page === at && position.step === step)
      expect(index, where).toBeGreaterThanOrEqual(0)
      await expectPosition(page, built, positions[index], where)
      return index
    }

    // Et trykk midt i en overgang mellom to trinn fullfører den, og det neste går videre.
    // Hvert trinn tar derfor ett eller to trykk, etter hvor fort de kommer.
    const presses = positions.findIndex((position) => position.page === P.backdrop && position.step === 2)
    for (let i = 0; i < presses; i++) await page.keyboard.press('ArrowRight', { delay: 0 })
    const forward = await landed('etter raske trykk fremover')
    expect(forward).toBeGreaterThanOrEqual(Math.floor(presses / 2))
    expect(forward).toBeLessThanOrEqual(presses)

    // Bakover flytter hvert trykk seg, også midt i en overgang.
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft', { delay: 0 })
    expect(await landed('etter raske trykk bakover')).toBe(forward - 4)

    // Frem og tilbake om hverandre, midt i overganger og trinn.
    for (let i = 0; i < 12; i++) await page.keyboard.press(i % 3 === 2 ? 'ArrowLeft' : 'ArrowRight', { delay: 0 })
    await landed('etter blandede trykk')
    await expect(presentView(page).locator('.present__page[data-role="current"]')).toHaveCount(1)
  })

  test('sonenes geometri er den samme i alle trinn, og et skjult kort tar plass uten å kunne treffes', async ({ page }) => {
    const built = await presentStepsDeck(page)
    const positions = expectedPositions(built).filter((position) => position.page === P.nested)
    await goToPage(page, built, P.nested)
    const initial = await slideZoneRects(presentView(page))
    expect(Object.keys(initial)).toHaveLength(4)

    for (const position of positions) {
      if (position.step > 0) await page.keyboard.press('ArrowRight')
      await expectPosition(page, built, position, 'nøstet')
      expect(await slideZoneRects(presentView(page)), `trinn ${position.step}`).toEqual(initial)
      for (const [content, state] of Object.entries(position.shown)) {
        const zone = presentView(page).locator(`.present__page[data-role="current"] .slide-zone[data-node-id="${built.zoneOf[content]}"]`)
        const hit = await zone.evaluate((element) => {
          const box = element.getBoundingClientRect()
          const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          return { inside: !!at && element.contains(at), inert: element.closest('[inert]') !== null, hidden: element.getAttribute('aria-hidden') }
        })
        if (state === 'hidden') expect(hit, `skjult i trinn ${position.step}`).toEqual({ inside: false, inert: true, hidden: 'true' })
        else expect(hit.inside, `synlig i trinn ${position.step}`).toBe(true)
      }
    }
    await page.keyboard.press('Escape')

    // Og de samme rektanglene som editoren tegner for sliden uten trinntilstand.
    await page.getByTestId('filmstrip-item').nth(P.nested - 1).getByTestId('filmstrip-thumb').click()
    const editorRects = await slideZoneRects(stage(page))
    for (const [id, rect] of Object.entries(initial)) {
      rect.forEach((value, i) => expect(Math.abs(value - editorRects[id][i]), `${id} mot editoren`).toBeLessThanOrEqual(0.5))
    }
  })

  test('nedtoningen ganges aldri gjennom treet, og bakgrunnsuskarpheten består i hvert trinn', async ({ page }) => {
    const built = await presentStepsDeck(page)
    const positions = expectedPositions(built).filter((position) => position.page === P.backdrop)
    await goToPage(page, built, P.backdrop)
    for (const position of positions) {
      if (position.step > 0) await page.keyboard.press('ArrowRight')
      // `expectPosition` sammenligner også den effektive opasiteten: 1, eller
      // nøyaktig nedtoningen (aldri nedtoningen i andre).
      await expectPosition(page, built, position, 'uskarpe kort')
      const roots = await presentView(page).evaluate((root) => {
        const found: string[] = []
        for (const layer of root.querySelectorAll('.present__page[data-role="current"] .surface-layer--filter')) {
          for (let node = layer.parentElement; node && node !== root; node = node.parentElement) {
            const s = getComputedStyle(node)
            if (Number(s.opacity) < 1 || s.filter !== 'none' || (s.maskImage && s.maskImage !== 'none') || s.mixBlendMode !== 'normal') {
              found.push(`${node.tagName.toLowerCase()}.${[...node.classList].join('.')}`)
            }
          }
        }
        return found
      })
      expect(roots, `ingen forfader skjuler bakgrunnen for filterlaget i trinn ${position.step}`).toEqual([])
      const filters = await presentView(page).locator('.present__page[data-role="current"] .surface-layer--filter').count()
      expect(filters, 'kortene har fortsatt filterlag').toBeGreaterThanOrEqual(3)
    }
  })

  test('den animerte mesh-gradienten fortsetter uten omstart når trinnene skifter', async ({ page }) => {
    const built = await presentStepsDeck(page)
    await goToPage(page, built, P.nested)
    const layer = presentView(page).locator('.present__page[data-role="current"] .slide > .mesh-animation-layer, .slide > .mesh-animation-layer').first()
    await expect(layer).toBeVisible()
    await layer.evaluate((element) => ((element as unknown as { stepsMark: boolean }).stepsMark = true))
    const corner = async () => visible(page, await areaOf(layer, { x: 0.01, y: 0.02, width: 0.1, height: 0.1 }))
    for (let step = 1; step <= 5; step++) {
      const before = await corner()
      await page.keyboard.press('ArrowRight')
      await playerSettled(page)
      expect(await layer.evaluate((element) => (element as unknown as { stepsMark?: boolean }).stepsMark), `samme lag etter trinn ${step}`).toBe(true)
      // Bildet hopper ikke tilbake til start: det er nær der det var, og beveger seg videre.
      expect(difference(before, await corner()), `ingen omstart i trinn ${step}`).toBeLessThan(20)
    }
    await expectMoving(page, layer)
  })

  test('overgangene arves fra slide, inndeling og presentasjon, og spilles i begge retninger', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const guard = watchForErrors(page)
    const built = await presentStepsDeck(page)
    const positions = expectedPositions(built)
    for (let i = 1; i < positions.length; i++) {
      const into = positions[i]
      const turnsPage = into.page !== positions[i - 1].page
      const stop = await recordMotion(page)
      await page.keyboard.press('ArrowRight')
      await playerSettled(page)
      const record = await stop()
      const expected = turnsPage ? EXPECTED_TRANSITION_INTO[into.page] : null
      expect(record.transitions, `overgang inn til side ${into.page}, trinn ${into.step}`).toEqual(expected ? [expected] : [])
      expect(record.maxPages, `høyst to sider samtidig inn til side ${into.page}`).toBeLessThanOrEqual(2)
      if (!expected && turnsPage) expect(record.maxPages, `momentant inn til side ${into.page}`).toBeLessThanOrEqual(1)
      expect(record.leavingNotInert, 'den utgående siden er inert').toBe(false)
      expect(record.maxVideoFrames, 'aldri to videospillere').toBeLessThanOrEqual(1)
      expect(record.maxMiniapps, 'aldri to miniapper').toBeLessThanOrEqual(1)
      // Den utgående siden står i trinnet den ble forlatt i, uendret hele overgangen.
      if (expected) {
        expect(record.leavingStates, `utgående side ${positions[i - 1].page} inn til side ${into.page}`).toEqual([
          leavingSnapshot(built, positions[i - 1]),
        ])
      }
    }

    // Bakover brukes overgangen til siden med høyest indeks av de to, motsatt vei.
    for (let i = positions.length - 1; i > 0; i--) {
      const from = positions[i]
      const turnsPage = from.page !== positions[i - 1].page
      const stop = await recordMotion(page)
      await page.keyboard.press('ArrowLeft')
      await playerSettled(page)
      const record = await stop()
      const expected = turnsPage ? EXPECTED_TRANSITION_INTO[from.page] : null
      expect(record.transitions, `overgang tilbake fra side ${from.page}`).toEqual(expected ? [expected] : [])
      // Bakover fra utgangstilstanden: ingen skjult eller nedtonet tilstand endrer seg på siden som forlates.
      if (expected) expect(record.leavingStates, `utgående side ${from.page} bakover`).toEqual([leavingSnapshot(built, from)])
    }
    expect(guard.errors).toEqual([])
  })

  test('fade ut – fade inn går gjennom presentasjonsflatens bakgrunn, uten lysglimt', async ({ page }) => {
    // Sidens klokke styres, så overgangen står til den er målt: tidsuret som
    // avslutter den går ikke før klokken slippes.
    await page.clock.install()
    const built = await presentStepsDeck(page)
    await goToPage(page, built, P.transitionsSection)
    const slide = presentView(page).locator('.present__stage')
    const area = await areaOf(slide)
    const leaving = await visible(page, area)
    // Lysheten i hvert prøvepunkt: et mellombilde får aldri være lysere enn det
    // samme punktet er på sidene på hver side av overgangen.
    const lightness = (samples: number[]) =>
      Array.from({ length: samples.length / 3 }, (_, i) => 0.2126 * samples[3 * i] + 0.7152 * samples[3 * i + 1] + 0.0722 * samples[3 * i + 2])
    const stop = await recordMotion(page)
    const frames = await frozenTransition(page, 'ArrowRight', 'fade-through', () => visible(page, area))
    expect((await stop()).transitions, 'overgangen spilles').toEqual(['fade-through'])
    const entering = await visible(page, area)
    const [before, after] = [lightness(leaving), lightness(entering)]
    for (const [f, frame] of frames.entries()) {
      const brighter = lightness(frame).filter((value, i) => value > Math.max(before[i], after[i]) + 8)
      expect(brighter, `bilde ${f}: punkter lysere enn begge sidene`).toEqual([])
    }
    // Og den går gjennom den mørke flaten: midt i er bildet mørkere enn begge sidene.
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
    expect(mean(lightness(frames[TRANSITION_FRACTIONS.indexOf(0.5)])), 'mørkere enn begge sidene midt i').toBeLessThan(0.8 * Math.min(mean(before), mean(after)))
  })

  test('siden som forlates står i trinnet den ble forlatt i, på hvert punkt i overgangen, begge veier', async ({ page }) => {
    await page.clock.install()
    const built = await presentStepsDeck(page)
    const positions = expectedPositions(built)
    const lastOnBackdrop = positions.filter((position) => position.page === P.backdrop).at(-1)!
    const firstOnOverrides = positions.find((position) => position.page === P.overrides)!
    // Fremover forlates side 8 med fremhevingen aktiv: de nedtonede kortene står nedtonet.
    await goToPage(page, built, P.backdrop)
    for (let step = 0; step < lastOnBackdrop.step; step++) {
      await page.keyboard.press('ArrowRight')
      await playerSettled(page)
    }
    await expectPosition(page, built, lastOnBackdrop, 'før overgangen fremover')
    const forward = await frozenTransition(page, 'ArrowRight', 'crossfade', () => leavingNow(page))
    expect(forward, 'side 8 forlatt fremover').toEqual(TRANSITION_FRACTIONS.map(() => leavingSnapshot(built, lastOnBackdrop)))
    // Bakover forlates side 9 i utgangstilstanden: det skjulte kortet står skjult.
    await expectPosition(page, built, firstOnOverrides, 'før overgangen bakover')
    const backward = await frozenTransition(page, 'ArrowLeft', 'crossfade', () => leavingNow(page))
    expect(backward, 'side 9 forlatt bakover').toEqual(TRANSITION_FRACTIONS.map(() => leavingSnapshot(built, firstOnOverrides)))
  })

  test('videoen på en side med overgang i arv: momentant skifte og aldri to spillere', async ({ page }) => {
    const built = await presentStepsDeck(page)
    await goToPage(page, built, P.video)
    const surface = presentView(page).getByTestId('video-page')
    await expect(surface.getByTestId('video-placeholder')).toContainText('Testvideo')
    await surface.getByTestId('video-play').click()
    const frame = presentView(page).getByTestId('video-player-frame')
    await expect(frame).toHaveAttribute('data-state', 'playing')
    await frame.evaluate((element) => ((element as unknown as { firstVisit: boolean }).firstVisit = true))
    const stop = await recordMotion(page)
    // Videosiden har knappene festet under sliden; miniappsiden har dem ikke på
    // skrivebordet, så veien tilbake derfra er piltasten.
    await page.getByTestId('present-next').click()
    await playerSettled(page)
    await expect(presentView(page)).toHaveAttribute('data-page', String(P.miniapp))
    await page.keyboard.press('ArrowLeft')
    await playerSettled(page)
    const record = await stop()
    expect(record.transitions, 'momentant til og fra en videoside').toEqual([])
    expect(record.maxVideoFrames).toBeLessThanOrEqual(1)
    // Tilbake på videosiden er det et nytt besøk: den gamle spilleren er revet ned,
    // og med seerens tillatelse starter en ny automatisk (videoen er merket for det).
    await expect(frame).toHaveAttribute('data-state', 'playing')
    await expect(frame).toHaveCount(1)
    expect(await frame.evaluate((element) => (element as unknown as { firstVisit?: boolean }).firstVisit ?? false), 'en ny spiller').toBe(false)
  })

  test('en kjørende miniapp eier fortsatt tastaturet og klikkene', async ({ page }) => {
    const built = await presentStepsDeck(page)
    await goToPage(page, built, P.miniapp)
    await presentView(page).getByRole('button', { name: 'Aktiver miniapp' }).click()
    await expect(presentView(page).locator('.interactive-runtime')).toBeVisible()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowLeft')
    await expect(presentView(page)).toHaveAttribute('data-page', String(P.miniapp))
    await page.getByRole('button', { name: 'Avslutt miniapp' }).click()
    await page.keyboard.press('ArrowRight')
    await expectPosition(page, built, expectedPositions(built).find((position) => position.page === P.cited)!, 'etter miniappen')
  })
})

test.describe('arbeidsflaten «Presentasjonstrinn»', () => {
  test('forhåndsvisningen på scenen viser de samme tilstandene som presentasjonen, uten å flytte noe', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const guard = watchForErrors(page)
    const built = buildStepsDeck()
    await openImportedDeck(page, built.deck, 'trinn.slaids', STEPS_DECK_FILES)
    const viewport = page.getByTestId('stage-viewport')
    const filmstrip = page.getByTestId('filmstrip-item')

    for (const target of [P.nested, P.backdrop, P.overrides]) {
      await filmstrip.nth(target - 1).getByTestId('filmstrip-thumb').click()
      await motionSettled(stage(page))
      // Vanlig redigering først: geometrien trinnene ikke skal endre.
      const editing = await slideZoneRects(stage(page))
      if (!(await page.getByTestId('steps-workspace').isVisible())) {
        await page.getByTestId('bottom-surface-steps').click()
      }
      const positions = expectedPositions(built).filter((position) => position.page === target)
      const rows = page.getByTestId('steps-workspace').getByTestId('steps-row')
      await expect(rows, `side ${target}`).toHaveCount(positions.length)
      // «Som publikum»: uten de stiplede omrissene over skjulte elementer.
      const audience = page.getByTestId('steps-audience')
      if ((await audience.getAttribute('aria-pressed')) !== 'true') await audience.click()
      await expect(audience).toHaveAttribute('aria-pressed', 'true')

      for (const position of positions) {
        await rows.nth(position.step).click()
        await expect(viewport).toHaveAttribute('data-step-preview', String(position.step))
        await motionSettled(stage(page))
        const where = `side ${target}, rad ${position.step}`
        expect(await readStepStates(stage(page), built), where).toEqual({ shown: drawnStates(position.shown), opacity: position.opacity })
        expect(await slideZoneRects(stage(page)), where).toEqual(editing)
        // Filmstripen viser alltid hele sliden.
        await expect(page.getByTestId('filmstrip').locator('[data-element-state]'), where).toHaveCount(0)
      }
    }

    // Sammenfoldet er det vanlig redigering igjen, med alt innhold.
    await page.getByTestId('theme-workspace-collapse').click()
    await expect(viewport).not.toHaveAttribute('data-step-preview')
    await expect(page.locator('[data-element-state]')).toHaveCount(0)
    expect(guard.errors).toEqual([])
  })
})

test.describe('redusert bevegelse', () => {
  test('alle trinn og sideskifter er momentane, med de samme trinnene', { tag: '@omr-presentasjon' }, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const built = await presentStepsDeck(page)
    const positions = expectedPositions(built)
    const stop = await recordMotion(page)
    for (let i = 1; i < positions.length; i++) {
      await page.keyboard.press('ArrowRight')
      // Ingen venting på animasjon: tilstanden er der straks.
      expect(await readPosition(page, built), `side ${positions[i].page}, trinn ${positions[i].step}`).toEqual({ ...positions[i], shown: drawnStates(positions[i].shown) })
    }
    const record = await stop()
    expect(record).toMatchObject({ transitions: [], animating: false, maxPages: 1 })
  })
})

test.describe('eldre presentasjoner', () => {
  test('en presentasjon uten overganger og trinn blar momentant, side for side, som før', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
    const base = createPresentation({ title: 'Eldre dekk' })
    const slide = () => createSlide({ title: 'Side', root: createSplit('x', [1, 1], [createLeaf(createUntitledCard()), createLeaf(createUntitledCard())]) })
    const deck = { ...base, slides: [base.slides[0], slide(), slide(), slide()] as typeof base.slides }
    await openImportedDeck(page, deck, 'eldre.slaids')
    await page.getByTestId('filmstrip-item').first().getByTestId('filmstrip-thumb').click()
    await page.getByTestId('present').click()
    const stop = await recordMotion(page)
    for (let index = 1; index <= 4; index++) {
      await expect(presentView(page)).toHaveAttribute('data-page', String(index))
      await expect(presentView(page)).toHaveAttribute('data-step', '0')
      await expect(presentView(page)).toHaveAttribute('data-step-count', '0')
      await expect(presentView(page).locator('[data-element-state]')).toHaveCount(0)
      await page.keyboard.press('ArrowRight')
    }
    await page.keyboard.press('ArrowLeft')
    await expect(presentView(page)).toHaveAttribute('data-page', '3')
    expect(await stop()).toMatchObject({ transitions: [], animating: false, maxPages: 1 })
  })
})

test.describe('statisk tegning', () => {
  test('editoren og miniatyrene viser alt innhold, uten trinntilstand', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const built = buildStepsDeck()
    await openImportedDeck(page, built.deck, 'trinn.slaids', STEPS_DECK_FILES)
    await page.getByTestId('filmstrip-item').nth(P.nested - 1).getByTestId('filmstrip-thumb').click()
    await motionSettled(stage(page))
    await expect(page.locator('[data-element-state]')).toHaveCount(0)
    await expect(page.getByTestId('stage-viewport')).not.toHaveAttribute('data-step-preview')
    for (const text of ['Første poeng', 'Andre poeng', 'Løsningen']) await expect(stage(page).getByText(text)).toBeVisible()
    const opacities = await stage(page).evaluate((root) =>
      [...root.querySelectorAll('.slide-zone')].map((zone) => {
        let product = 1
        for (let node: Element | null = zone.querySelector('img.image-panel__img, p') ?? zone; node && node !== root; node = node.parentElement) {
          product *= Number(getComputedStyle(node).opacity)
        }
        return product
      }),
    )
    expect(opacities).toEqual([1, 1, 1, 1])
  })

  test('duplisering av en slide med trinn gir kopien den samme sekvensen', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const built = buildStepsDeck()
    await serveVideoHost(page.context())
    await openImportedDeck(page, built.deck, 'trinn.slaids', STEPS_DECK_FILES)
    await chooseSlideAction(page, P.nested - 1, 'duplicate-slide')
    await expect(page.getByTestId('filmstrip-item')).toHaveCount(P.cited + 1)
    await expect(page.getByTestId('filmstrip-item').nth(P.nested)).toHaveClass(/filmstrip__item--active/)
    await page.getByTestId('present').click()
    const view = presentView(page)
    await expect(view).toHaveAttribute('data-page', String(P.nested + 1))
    const expected = expectedPositions(built).filter((position) => position.page === P.nested)
    // Originalens elementer i lesefølge; kopiens soner står i den samme rekkefølgen.
    const original = built.deck.slides.find((slide) => slide.id === built.slideIds.nested)
    if (original?.kind !== 'content') throw new Error('Side 7 er ikke en innholdsslide.')
    const order = collectLeaves(original.root).flatMap((leaf) => (leaf.content && leaf.content.id in expected[0].shown ? [leaf.content.id] : []))
    expect(order).toHaveLength(4)
    for (const position of expected) {
      if (position.step > 0) await page.keyboard.press('ArrowRight')
      await playerSettled(page)
      await expect(view).toHaveAttribute('data-step', String(position.step))
      await expect(view).toHaveAttribute('data-step-count', String(position.stepCount))
      const zones = await view.evaluate((root) =>
        [...root.querySelectorAll<HTMLElement>('.present__page[data-role="current"] .slide-zone[data-element-state]')].map((zone) => ({
          node: zone.dataset.nodeId!,
          state: zone.dataset.elementState,
        })),
      )
      // Kopien har nye id-er, men hvert element har samme tilstand som sitt original.
      expect(zones.map((zone) => zone.state), `kopien, trinn ${position.step}`).toEqual(order.map((id) => drawnStates(position.shown)[id]))
      // Og ingen av originalens soner.
      for (const zone of zones) expect(Object.values(built.zoneOf), `kopien, trinn ${position.step}`).not.toContain(zone.node)
    }
  })

  test('PDF-en har én side per side, og alt faglig innhold i vanlig formatering', { tag: '@omr-eksport' }, async ({ page }) => {
    await routeExportFonts(page)
    const built = buildStepsDeck()
    await serveVideoHost(page.context())
    await openImportedDeck(page, built.deck, 'trinn.slaids', STEPS_DECK_FILES)
    // Sonenes plass, målt i editoren der alt vises.
    await page.getByTestId('filmstrip-item').nth(P.nested - 1).getByTestId('filmstrip-thumb').click()
    await motionSettled(stage(page))
    const zones = await zoneRects(page)
    await backToLibrary(page)

    const pdf = await downloadPdf(page, 'overganger-og-trinn.pdf')
    // Ikke én side per trinn: nøyaktig sidene (12 skrevne og referansesiden).
    expect([...pdf.matchAll(/\/Type\s*\/Page\b/g)]).toHaveLength(P.references)
    const images = pdfImages(pdf)
    expect(images.length).toBeGreaterThanOrEqual(P.references)
    const nested = images[P.nested - 1]
    const scale = nested.width / 1600
    const at = (zone: (typeof zones)[number], fx = 0.5, fy = 0.5) =>
      nested.at(Math.floor((zone.x + zone.w * fx) * scale), Math.floor((zone.y + zone.h * fy) * scale)).slice(0, 3)
    // Kortene som er skjult i utgangstilstanden, står i PDF-en med sin hvite flate,
    // og bildet med sine farger (sirkelen midt i, blått i hjørnet).
    for (const zone of zones.filter((each) => each.id !== built.zoneOf[built.targets.image])) {
      expect(Math.min(...at(zone, 0.5, 0.8)), `kortet ${zone.id} er tegnet`).toBeGreaterThan(200)
    }
    const image = zones.find((each) => each.id === built.zoneOf[built.targets.image])!
    const [r, g, b] = at(image)
    expect(r > 200 && g > 150 && b < 120, `sirkelen i bildet: ${[r, g, b]}`).toBe(true)
  })
})
