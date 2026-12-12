/**
 * Del-bryteren i Supabase-modus: deling er en tilgangskontroll.
 *
 * Kjører i `supabase-auth`-prosjektet, mot Supabase-bygget og stubben i
 * `supabaseStub.ts`. Stubbens delings-endepunkt leser radene eierens skrivinger
 * etterlot, så det publikum får, følger av det bryteren faktisk lagret – ikke
 * av et svar testen har skrevet på forhånd. Lokal modus, der bryteren er
 * avslått, står i `sharing.spec.ts`.
 *
 * Det som prøves, er løftene bryteren gir eieren: lenken som kopieres, er den
 * som virker; QR-siden finnes bare mens delingen er på; og når delingen slås
 * av, er den gamle lenken død – også etter at delingen slås på igjen.
 */

import type { Browser, Page } from '@playwright/test'
import { expect, routeLocalFonts } from './fixtures'
import { createFromLibrary, waitForSaved, watchForErrors } from './helpers'
import { signIn, test } from './signIn'
import type { SupabaseStub } from './supabaseStub'

const TITLE = 'Delt med lenke'

/** Publikum: en egen nettleser uten innlogging, som bare har lenken. */
async function audience(browser: Browser, supabase: SupabaseStub): Promise<Page> {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  await routeLocalFonts(context)
  await supabase.install(context)
  return context.newPage()
}

/** Lenken slik eieren får den: fra «Kopier lenke», via utklippstavlen. */
async function copyLink(page: Page): Promise<string> {
  await page.getByTestId('copy-share-link').click()
  await expect(page.getByTestId('copy-share-link')).toHaveAccessibleName('Lenken er kopiert')
  return page.evaluate(() => navigator.clipboard.readText())
}

async function expectPublished(viewer: Page, link: string): Promise<void> {
  await viewer.goto(link)
  const view = viewer.getByTestId('present-view')
  await expect(view).toBeVisible()
  await expect(view).toContainText(TITLE)
  // Den delte visningen slutter med QR-siden.
  await viewer.keyboard.press('End')
  await expect(viewer.getByTestId('qr-page')).toBeVisible()
  await expect(view).toHaveAttribute('data-page', await view.getAttribute('data-page-count') ?? '')
}

async function expectDead(viewer: Page, link: string): Promise<void> {
  await viewer.goto(link)
  await expect(viewer.getByTestId('shared-not-found')).toBeVisible()
  await expect(viewer.getByTestId('present-view')).toHaveCount(0)
}

test('Del-bryteren gir en lenke som virker, og slår den av for godt', { tag: ['@pr', '@omr-deling'] }, async ({ page, context, browser, supabase, peder }) => {
  const guard = watchForErrors(page)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(test.info().project.use.baseURL!).origin,
  })
  await page.goto('/')
  await signIn(page, supabase, peder.email)
  await createFromLibrary(page, TITLE)
  await waitForSaved(page)

  const toggle = page.getByTestId('toggle-share')
  const qrInFilmstrip = page.getByTestId('filmstrip-qr')
  await expect(toggle).toHaveAttribute('data-state', 'off')
  await expect(page.getByTestId('copy-share-link')).toHaveCount(0)
  await expect(qrInFilmstrip).toHaveCount(0)

  // På: lenken som kopieres, er raden sin, og den viser presentasjonen.
  await toggle.click()
  await expect(toggle).toHaveAttribute('data-state', 'on')
  await expect(qrInFilmstrip).toHaveCount(1)
  const first = await copyLink(page)
  const [row] = supabase.rows('slaids_presentations')
  expect(new URL(first).pathname).toBe(`/s/${row.share_token}`)
  const viewer = await audience(browser, supabase)
  await expectPublished(viewer, first)

  // Av: lenken, QR-siden og den offentlige visningen forsvinner sammen.
  await toggle.click()
  await expect(toggle).toHaveAttribute('data-state', 'off')
  await expect(page.getByTestId('copy-share-link')).toHaveCount(0)
  await expect(qrInFilmstrip).toHaveCount(0)
  await expectDead(viewer, first)

  // På igjen: en ny lenke virker, og den gamle kommer ikke tilbake.
  await toggle.click()
  await expect(toggle).toHaveAttribute('data-state', 'on')
  const second = await copyLink(page)
  expect(second).not.toBe(first)
  await expectPublished(viewer, second)
  await expectDead(viewer, first)
  await viewer.context().close()

  // Delingen er ingen redigering: en endring etterpå lagres uten konflikt.
  await page.getByTestId('add-slide').click()
  await waitForSaved(page)
  expect(guard.errors).toEqual([])
})
