/**
 * Nøkkelbilder i en offentlig delt presentasjon (§ 24.2 M og O).
 *
 * Kjører i `supabase-auth`-prosjektet, som `presentation-steps-share-auth.spec.ts`:
 * øyeblikksbildet er bygget av den samme domenefunksjonen som publiserer det, og
 * testpresentasjonen spilles mot den samme fasiten som i lokal visning.
 */

import { expect, test } from './fixtures'
import { IMAGE_SVG } from './deckParts'
import { watchForErrors } from './helpers'
import { KEYFRAMES_DECK_PAGES, buildKeyframesDeck } from './keyframesDeck'
import { playDeckBack, playDeckForward } from './keyframesPlayer'
import { serveSharedDeck } from './sharedDeck'
import { presentView } from './stepsPlayer'

test('en delt presentasjon spiller de samme nøkkelbildene som lokal visning', { tag: ['@pr', '@omr-deling'] }, async ({ page, context }) => {
  test.slow()
  const watcher = watchForErrors(page)
  const built = buildKeyframesDeck()
  await page.clock.install()
  await page.goto(await serveSharedDeck(context, built.deck, IMAGE_SVG))
  await expect(presentView(page)).toHaveAttribute('data-page', '1')
  await page.clock.pauseAt(new Date(Date.now() + 60_000))

  await playDeckForward(page, built)
  await expect(presentView(page)).toHaveAttribute('data-page', String(KEYFRAMES_DECK_PAGES.plain))
  await playDeckBack(page, built)
  expect(watcher.errors).toEqual([])
})
