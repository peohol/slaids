/**
 * Overganger og eldre presentasjonstrinn i en offentlig delt presentasjon
 * (`IMPLEMENTATION_PLAN.md` § 24.1 G og § 24.2 L). Øyeblikksbildet er publisert
 * før skjema v33, så trinnene gjøres om til nøkkelbilder når det åpnes.
 *
 * Kjører i `supabase-auth`-prosjektet, som `video-share-auth.spec.ts`: bare
 * Supabase-bygget har et delings-endepunkt, og her svares det med et
 * øyeblikksbilde som det publiseringen lagret i skjema v31.
 * Testpresentasjonen spilles med nøyaktig de samme forventningene som i lokal
 * visning (`presentation-steps.spec.ts`), pluss QR-siden som bare den delte
 * visningen har.
 */

import { expect, test } from './fixtures'
import { watchForErrors } from './helpers'
import { EXPECTED_TRANSITION_INTO, STEPS_DECK_PAGES, STEPS_IMAGE_SVG, buildStepsDeck, expectedPositions } from './stepsDeck'
import { expectPosition, playerSettled, presentView, recordMotion } from './stepsPlayer'
import { SUPABASE_E2E_URL, SupabaseStub } from './supabaseStub'
import { serveVideoHost } from './videoHost'
import { buildSharedSnapshot } from '../src/domain/sharing'

const TOKEN = '7d2e3b4c-5e6f-4071-9b8c-0d1e2f3a4b5c'

test('en delt presentasjon spiller de samme nøkkelbildene og overgangene som lokal visning', { tag: ['@pr', '@omr-deling'] }, async ({ page, context }) => {
  const guard = watchForErrors(page)
  await new SupabaseStub().install(context)
  await serveVideoHost(context, 'dist-e2e-supabase')
  const built = buildStepsDeck()
  const snapshot = { ...buildSharedSnapshot(built.deck), schemaVersion: built.stored.schemaVersion, slides: built.stored.slides }
  await context.route(`${SUPABASE_E2E_URL}/functions/v1/slaids-share**`, (route) => {
    const query = new URL(route.request().url()).searchParams
    if (query.get('token') !== TOKEN) return route.fulfill({ status: 404, body: '' })
    if (query.get('asset')) {
      return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: STEPS_IMAGE_SVG, headers: { 'access-control-allow-origin': '*' } })
    }
    return route.fulfill({ status: 200, json: snapshot, headers: { 'access-control-allow-origin': '*' } })
  })

  await page.goto(`/s/${TOKEN}`)
  await expect(presentView(page)).toBeVisible()
  // Den delte visningen slutter med QR-siden, som arver presentasjonens overgang.
  const qr = STEPS_DECK_PAGES.references + 1
  const positions = [...expectedPositions(built), { page: qr, step: 0, stepCount: 0, shown: {}, opacity: {} }]
  const transitionInto = { ...EXPECTED_TRANSITION_INTO, [qr]: 'crossfade' as const }
  await expect(presentView(page)).toHaveAttribute('data-page-count', String(qr))
  await expect(page.getByTestId('present-exit')).toHaveCount(0)

  await expectPosition(page, built, positions[0], 'delt, start')
  for (let i = 1; i < positions.length; i++) {
    const turnsPage = positions[i].page !== positions[i - 1].page
    const stop = await recordMotion(page)
    await page.keyboard.press('ArrowRight')
    await expectPosition(page, built, positions[i], 'delt, fremover')
    const expected = turnsPage ? transitionInto[positions[i].page] : null
    expect((await stop()).transitions, `delt, overgang inn til side ${positions[i].page}`).toEqual(expected ? [expected] : [])
  }
  for (let i = positions.length - 2; i >= 0; i--) {
    await page.keyboard.press('ArrowLeft')
    await expectPosition(page, built, positions[i], 'delt, bakover')
  }

  // Escape gjør ingenting her: det er ingen vei ut av den offentlige visningen.
  await page.keyboard.press('Escape')
  await playerSettled(page)
  await expect(presentView(page)).toBeVisible()
  expect(guard.errors).toEqual([])
})
