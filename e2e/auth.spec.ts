/**
 * Signing in with an emailed code, against a stubbed Supabase project.
 *
 * Runs in the `supabase-auth` project: the app built in Supabase mode, with
 * every request to Supabase answered by `supabaseStub.ts`. No email is sent;
 * the test reads the code from the stub's outbox.
 */

import type { Browser, BrowserContext, Page } from '@playwright/test'
import { audit, SCHEMES } from './axe'
import { expect, routeLocalFonts } from './fixtures'
import { addPage, createFromLibrary, toast, waitForSaved, watchForErrors } from './helpers'
import { requestCode, signIn, test } from './signIn'
import { SESSION_STORAGE_KEY, SUPABASE_E2E_URL, type SupabaseStub } from './supabaseStub'

/**
 * A browser opened again after being closed: what was kept on the device
 * (cookies, `localStorage`) carries over, `sessionStorage` does not.
 */
async function reopenBrowser(
  browser: Browser,
  previous: BrowserContext,
  supabase: SupabaseStub,
): Promise<Page> {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    storageState: await previous.storageState(),
  })
  await routeLocalFonts(context)
  await supabase.install(context)
  const page = await context.newPage()
  await page.goto('/')
  return page
}

test.describe('innlogging med engangskode', () => {
  test('logger inn med koden fra e-posten, uten passord', { tag: ['@pr', '@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    const guard = watchForErrors(page)
    await page.goto('/')

    await expect(page.getByTestId('sign-in')).toBeVisible()
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
    await requestCode(page, ` ${peder.email.toUpperCase()} `)
    await expect(page.getByTestId('sign-in-address')).toHaveText(peder.email.toUpperCase().trim())
    expect(supabase.outbox).toHaveLength(1)

    // Den siste sifferen sender inn skjemaet selv.
    await page.getByTestId('sign-in-code').pressSequentially(supabase.latestCode(peder.email))

    await expect(page.getByTestId('presentation-grid')).toBeVisible()
    await expect(page.getByTestId('library-footer')).toContainText(peder.email)
    expect(guard.errors).toEqual([])
  })

  test('sier fra om en adresse uten konto, og oppretter ingen', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase }) => {
    await page.goto('/')
    await page.getByTestId('sign-in-email').fill('ukjent@example.com')
    await page.getByTestId('sign-in-send').click()

    await expect(page.getByTestId('sign-in-error')).toContainText('har ikke en Slaids-konto')
    await expect(page.getByTestId('sign-in-error')).toContainText('administrator')
    await expect(page.getByTestId('sign-in-code')).toHaveCount(0)
    expect(supabase.users).toHaveLength(0)
    expect(supabase.outbox).toHaveLength(0)
  })

  test('avviser feil kode og lar brukeren prøve igjen', { tag: ['@pr', '@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    await page.goto('/')
    await requestCode(page, peder.email)
    const code = supabase.latestCode(peder.email)
    const wrong = code === '000000' ? '111111' : '000000'

    await page.getByTestId('sign-in-code').fill(wrong)

    await expect(page.getByTestId('sign-in-error')).toContainText('stemmer ikke')
    await expect(page.getByTestId('sign-in-code')).toHaveValue('')
    await expect(page.getByTestId('sign-in-code')).toBeFocused()

    await page.getByTestId('sign-in-code').fill(code)
    await expect(page.getByTestId('presentation-grid')).toBeVisible()
  })

  test('tar imot en kode limt inn med mellomrom', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    await page.goto('/')
    await requestCode(page, peder.email)
    const code = supabase.latestCode(peder.email)

    await page.getByTestId('sign-in-code').fill(`${code.slice(0, 3)} ${code.slice(3)}`)

    await expect(page.getByTestId('presentation-grid')).toBeVisible()
  })

  test('utløpt kode: venter, sender ny kode og logger inn med den', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    await page.clock.install()
    await page.goto('/')
    await requestCode(page, peder.email)
    const first = supabase.latestCode(peder.email)
    supabase.expireCodes()

    await page.getByTestId('sign-in-code').fill(first)
    await expect(page.getByTestId('sign-in-error')).toContainText('utløpt')

    // Ny kode først etter ventetiden.
    const resend = page.getByTestId('sign-in-resend')
    await expect(resend).toBeDisabled()
    await expect(resend).toHaveText(/Send ny kode om \d+ s/)
    await page.clock.fastForward('00:30')
    await expect(resend).toBeDisabled()
    await page.clock.fastForward('00:31')
    await expect(resend).toBeEnabled()
    await expect(resend).toHaveText('Send ny kode')

    supabase.cooldownSeconds = 0
    await resend.click()
    await expect(page.getByTestId('sign-in-notice')).toContainText('nyeste e-posten')
    expect(supabase.outbox).toHaveLength(2)
    await expect(resend).toBeDisabled()

    await page.getByTestId('sign-in-code').fill(supabase.latestCode(peder.email))
    await expect(page.getByTestId('presentation-grid')).toBeVisible()
  })

  test('følger ventetiden Supabase oppgir, og lar en nylig sendt kode brukes', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    await page.goto('/')
    await requestCode(page, peder.email)
    const code = supabase.latestCode(peder.email)

    // Siden lastes på nytt før koden er skrevet inn, og brukeren ber om en kode igjen.
    await page.reload()
    await page.getByTestId('sign-in-email').fill(peder.email)
    await page.getByTestId('sign-in-send').click()

    await expect(page.getByTestId('sign-in-notice')).toContainText('nettopp sendt en kode')
    await expect(page.getByTestId('sign-in-resend')).toBeDisabled()
    expect(supabase.outbox).toHaveLength(1)

    await page.getByTestId('sign-in-code').fill(code)
    await expect(page.getByTestId('presentation-grid')).toBeVisible()
  })

  test('kan gå tilbake og bruke en annen adresse', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ page, peder }) => {
    await page.goto('/')
    await requestCode(page, peder.email)

    await page.getByTestId('sign-in-change-email').click()

    await expect(page.getByTestId('sign-in-email')).toHaveValue(peder.email)
    await expect(page.getByTestId('sign-in-code')).toHaveCount(0)
  })
})

test.describe('hold meg innlogget', () => {
  test('husket innlogging overlever at nettleseren lukkes', { tag: ['@pr', '@omr-deling', '@omr-bibliotek'] }, async ({ browser, context, page, supabase, peder }) => {
    await page.goto('/')
    await signIn(page, supabase, peder.email, { remember: true })

    const reopened = await reopenBrowser(browser, context, supabase)

    await expect(reopened.getByTestId('presentation-grid')).toBeVisible()
    await expect(reopened.getByTestId('sign-in')).toHaveCount(0)
    await reopened.context().close()
  })

  test('uten valget varer innloggingen bare nettleserøkten', { tag: ['@pr', '@omr-deling', '@omr-bibliotek'] }, async ({ browser, context, page, supabase, peder }) => {
    await page.goto('/')
    await signIn(page, supabase, peder.email)
    expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_STORAGE_KEY)).toBeNull()

    // En omlasting i samme fane er fortsatt samme nettleserøkt …
    await page.reload()
    await expect(page.getByTestId('presentation-grid')).toBeVisible()

    // … men en nettleser som er lukket og åpnet igjen, må logge inn på nytt.
    const reopened = await reopenBrowser(browser, context, supabase)
    await expect(reopened.getByTestId('sign-in')).toBeVisible()
    await reopened.context().close()
  })

  test('neste bruker i samme nettleser åpner ikke det forrige brukeren hadde åpent', { tag: ['@pr', '@omr-deling', '@omr-bibliotek'] }, async ({ browser, context, page, supabase, peder }) => {
    const other = supabase.addUser('annen@example.com')
    await page.goto('/')
    await signIn(page, supabase, peder.email)
    await createFromLibrary(page, 'Peders')
    await waitForSaved(page)

    // Nettleseren lukkes uten utlogging; økten var bare for fanen.
    const reopened = await reopenBrowser(browser, context, supabase)
    await signIn(reopened, supabase, other.email)

    await expect(reopened.getByTestId('presentation-card')).toHaveCount(0)
    await expect(reopened.getByTestId('editor')).toHaveCount(0)
    await reopened.context().close()
  })

  test('en ny innlogging uten valget fjerner en tidligere husket økt', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ browser, context, page, supabase, peder }) => {
    const other = supabase.addUser('annen@example.com')
    await page.goto('/')
    await signIn(page, supabase, peder.email, { remember: true })
    await page.getByTestId('sign-out').click()

    await signIn(page, supabase, other.email)

    // Ingen økt – verken Peders eller den nye – ligger igjen på enheten.
    expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_STORAGE_KEY)).toBeNull()
    const reopened = await reopenBrowser(browser, context, supabase)
    await expect(reopened.getByTestId('sign-in')).toBeVisible()
    await reopened.context().close()
  })
})

test.describe('arbeidsposisjon', () => {
  test('en annen enhet åpner der brukeren sist var', { tag: ['@pr', '@omr-bibliotek'] }, async ({ browser, page, supabase, peder }) => {
    await page.goto('/')
    await signIn(page, supabase, peder.email)
    await createFromLibrary(page, 'Fra PC-en')
    const stored = () => supabase.rows('slaids_work_positions')
    await expect.poll(stored).toEqual([
      expect.objectContaining({ owner_id: peder.id, surface: 'presentation', slide_id: expect.any(String) }),
    ])
    const opening = stored()[0].slide_id
    // Forsiden er ikke der et dekk ellers åpnes, så den viser at det er sliden
    // brukeren sist så på, som følger med.
    await page.locator('[data-testid="filmstrip-item"] [data-testid="filmstrip-thumb"]').first().click()
    await expect(page.locator('[data-testid="filmstrip-thumb"][aria-current="true"]')).toHaveAccessibleName('Forside')
    await waitForSaved(page)
    await expect.poll(() => stored()[0].slide_id).not.toBe(opening)

    // En annen enhet: ingen felles lagring, bare samme konto.
    const device = await browser.newContext({ baseURL: test.info().project.use.baseURL })
    await routeLocalFonts(device)
    await supabase.install(device)
    const other = await device.newPage()
    await other.goto('/')
    supabase.cooldownSeconds = 0
    await requestCode(other, peder.email)
    await other.getByTestId('sign-in-code').fill(supabase.latestCode(peder.email))
    await expect(other.getByTestId('editor')).toBeVisible()
    await expect(other.getByTestId('presentation-title')).toHaveText('Fra PC-en')
    await expect(other.locator('[data-testid="filmstrip-thumb"][aria-current="true"]')).toHaveAccessibleName('Forside')

    // Å gå tilbake til biblioteket der, gjør biblioteket til stedet neste start åpner.
    await other.getByTestId('back-to-library').click()
    await expect(other.getByTestId('presentation-grid')).toBeVisible()
    await expect.poll(stored).toEqual([
      expect.objectContaining({ owner_id: peder.id, surface: 'library', presentation_id: null, slide_id: null }),
    ])
    await device.close()
  })
})

test.describe('ut og inn', () => {
  test('logger ut og inn igjen uten at noe går tapt', { tag: ['@pr', '@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    const guard = watchForErrors(page)
    await page.goto('/')
    await signIn(page, supabase, peder.email)

    await createFromLibrary(page, 'Lagret i skyen')
    await waitForSaved(page)
    await page.getByTestId('back-to-library').click()
    await expect(page.getByTestId('presentation-card')).toHaveCount(1)

    await page.getByTestId('sign-out').click()
    await expect(page.getByTestId('sign-in')).toBeVisible()
    await expect(page.getByTestId('sign-in-email')).toHaveValue('')

    supabase.cooldownSeconds = 0
    await signIn(page, supabase, peder.email)
    await expect(page.getByTestId('presentation-card')).toHaveCount(1)
    await expect(page.getByTestId('presentation-card')).toContainText('Lagret i skyen')
    expect(guard.errors).toEqual([])
  })

  test('lager ingen presentasjon med feil henvisningsstil når standardvalget ikke kan hentes', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    // Innstillingene svarer ikke: verken ved innloggingen eller ved oppretting.
    const settings = `**/rest/v1/slaids_user_settings*`
    await page.route(settings, (route) => route.fulfill({ status: 503, body: '{"message":"utilgjengelig"}' }))
    await page.goto('/')
    await signIn(page, supabase, peder.email)

    await page.getByTestId('new-presentation').click()
    await page.getByTestId('presentation-title-input').fill('Må vente')
    await page.getByTestId('create-presentation').click()
    await expect(toast(page, 'Kunne ikke hente standardvalget ditt for referanser')).toBeVisible()
    // Vinduet står åpent med navnet, og ingenting er lagret.
    await expect(page.getByTestId('presentation-title-input')).toHaveValue('Må vente')
    expect(supabase.rows('slaids_presentations')).toHaveLength(0)

    // Når innstillingene svarer igjen, går det med samme knapp.
    await page.unroute(settings)
    await page.getByTestId('create-presentation').click()
    await expect(page.getByTestId('editor')).toBeVisible()
    expect(supabase.rows('slaids_presentations')).toHaveLength(1)
  })
})

test.describe('tilgangslisten', () => {
  test('en Auth-bruker som ikke er Slaids-bruker kommer ikke inn', { tag: ['@pr', '@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase }) => {
    const outsider = supabase.addUser('annen-app@example.com', { member: false })
    await page.goto('/')
    await requestCode(page, outsider.email)
    await page.getByTestId('sign-in-code').fill(supabase.latestCode(outsider.email))

    await expect(page.getByTestId('auth-no-access')).toBeVisible()
    await expect(page.getByTestId('auth-no-access')).toContainText(outsider.email)
    await expect(page.getByTestId('presentation-grid')).toHaveCount(0)

    await page.getByTestId('auth-sign-out').click()
    await expect(page.getByTestId('sign-in')).toBeVisible()
  })

  test('en deaktivert konto kommer ikke inn', { tag: ['@pr', '@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase }) => {
    const user = supabase.addUser('deaktivert@example.com', { active: false })
    await page.goto('/')
    await requestCode(page, user.email)
    await page.getByTestId('sign-in-code').fill(supabase.latestCode(user.email))

    await expect(page.getByTestId('auth-deactivated')).toBeVisible()
    await expect(page.getByTestId('presentation-grid')).toHaveCount(0)

    // Reaktivert: en ny sjekk slipper brukeren inn uten ny innlogging.
    supabase.setActive(user, true)
    await page.getByTestId('auth-recheck').click()
    await expect(page.getByTestId('presentation-grid')).toBeVisible()
  })

  test('deaktivering stenger en økt som allerede er åpen', { tag: ['@pr', '@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    await page.clock.install()
    await page.goto('/')
    await signIn(page, supabase, peder.email)

    supabase.setActive(peder, false)
    // Når brukeren kommer tilbake til fanen.
    await page.clock.fastForward('00:20')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))

    await expect(page.getByTestId('auth-deactivated')).toBeVisible()
    await expect(page.getByTestId('presentation-grid')).toHaveCount(0)
  })

  test('en retur til fanen like etter forrige sjekk blir sjekket når ventetiden er over', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    await page.clock.install()
    await page.goto('/')
    await signIn(page, supabase, peder.email)

    // Tilbake i fanen etter fem sekunder – for tidlig for en ny sjekk.
    await page.clock.fastForward('00:05')
    supabase.setActive(peder, false)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByTestId('presentation-grid')).toBeVisible()

    // Fanen beholder fokus; ingen ny hendelse kommer. Sjekken kommer likevel.
    await page.clock.fastForward('00:11')
    await expect(page.getByTestId('auth-deactivated')).toBeVisible()
  })
})

test.describe('tilgjengelighet og små skjermer', () => {
  for (const [name, scheme] of SCHEMES) {
    test(`innloggingsskjermene består WCAG-revisjonen i ${name} utseende`, { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
      const outsider = supabase.addUser('annen-app@example.com', { member: false })
      await page.emulateMedia({ colorScheme: scheme })
      await page.goto('/')

      await expect(page.getByTestId('sign-in-email')).toBeVisible()
      expect(await audit(page)).toEqual([])

      await requestCode(page, peder.email)
      await page.getByTestId('sign-in-code').fill('000000')
      await expect(page.getByTestId('sign-in-error')).toBeVisible()
      expect(await audit(page)).toEqual([])

      await page.getByTestId('sign-in-change-email').click()
      await signInWithoutLibrary(page, supabase, outsider.email)
      await expect(page.getByTestId('auth-no-access')).toBeVisible()
      expect(await audit(page)).toEqual([])
    })
  }

  test('får plass på en telefon uten sidelengs rulling', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ page, peder }) => {
    await page.setViewportSize({ width: 360, height: 640 })
    await page.goto('/')
    await requestCode(page, peder.email)

    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    expect(fits).toBe(true)
    for (const id of ['sign-in-code', 'sign-in-verify', 'sign-in-resend', 'sign-in-change-email']) {
      const box = await page.getByTestId(id).boundingBox()
      expect(box, id).not.toBeNull()
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(360)
    }
  })
})

test.describe('OAuth-samtykke', () => {
  test('logger inn på stedet og viser samtykket på samme adresse', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    const address = '/oauth/consent?authorization_id=auth-123'
    await page.goto(address)

    await signInWithoutLibrary(page, supabase, peder.email)

    await expect(page.getByTestId('oauth-consent')).toBeVisible()
    await expect(page.getByTestId('oauth-consent-client')).toHaveText('Testklient')
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(address)
  })
})

/** Sign in where the page behind the gate is not the library. */
async function signInWithoutLibrary(page: Page, supabase: SupabaseStub, email: string): Promise<void> {
  await requestCode(page, email)
  await page.getByTestId('sign-in-code').fill(supabase.latestCode(email))
  await expect(page.getByTestId('sign-in')).toHaveCount(0)
}

test.describe('administrasjon', () => {
  test('en administrator legger til en bruker som får sitt eget, tomme bibliotek', { tag: ['@pr', '@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    const guard = watchForErrors(page)
    await page.goto('/')
    await signIn(page, supabase, peder.email)
    await createFromLibrary(page, 'Bare min')
    await waitForSaved(page)
    await page.getByTestId('back-to-library').click()

    await page.getByTestId('library-administration').click()
    await page.getByTestId('open-admin-users').click()
    const modal = page.getByTestId('admin-users-modal')
    await expect(modal.getByTestId('admin-user-row')).toHaveCount(1)
    await expect(modal.getByTestId('admin-user-row')).toContainText(`${peder.email} (deg)`)

    await modal.getByTestId('admin-user-email').fill('ny@example.com')
    await modal.getByTestId('admin-user-add').click()
    await expect(modal.getByTestId('admin-user-row')).toHaveCount(2)
    await expect(modal.getByTestId('admin-user-row').filter({ hasText: 'ny@example.com' })).toContainText('Bruker')
    await modal.getByRole('button', { name: 'Lukk' }).click()

    await page.getByTestId('sign-out').click()
    supabase.cooldownSeconds = 0
    await signIn(page, supabase, 'ny@example.com')
    await expect(page.getByTestId('presentation-card')).toHaveCount(0)
    // Bare administratorer ser menyen.
    await expect(page.getByTestId('library-administration')).toHaveCount(0)
    expect(guard.errors).toEqual([])
  })

  test('gir administratorrollen og deaktiverer etter bekreftelse', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    const anna = supabase.addUser('anna@example.com')
    await page.goto('/')
    await signIn(page, supabase, peder.email)
    await page.getByTestId('library-administration').click()
    await page.getByTestId('open-admin-users').click()
    const row = page.getByTestId('admin-users-modal').getByTestId('admin-user-row').filter({ hasText: anna.email })

    await row.getByTestId('admin-user-promote').click()
    await expect(row).toContainText('Administrator')
    expect(supabase.access.get(anna.id)?.role).toBe('admin')

    await row.getByTestId('admin-user-deactivate').click()
    await page.getByTestId('confirm-dialog').getByTestId('confirm-accept').click()
    await expect(row).toContainText('Deaktivert')
    expect(supabase.access.get(anna.id)?.active).toBe(false)
  })
})

test.describe('ulagrede endringer når innloggingen eller nettet forsvinner', () => {
  const PRESENTATIONS = `${SUPABASE_E2E_URL}/rest/v1/slaids_presentations**`

  /** Hvor mange nødkopier nettleseren har, lest rett fra IndexedDB. */
  function recoveryCopyCount(page: Page): Promise<number> {
    return page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const open = indexedDB.open('slaids-recovery')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const db = open.result
            if (!db.objectStoreNames.contains('copies')) {
              db.close()
              resolve(0)
              return
            }
            const count = db.transaction('copies').objectStore('copies').count()
            count.onsuccess = () => {
              db.close()
              resolve(count.result)
            }
            count.onerror = () => reject(count.error)
          }
        }),
    )
  }

  /**
   * Brukeren logger ut i en annen fane. Den fanen kan åpne det samme dekket der
   * brukeren var; den tilbyr ikke denne fanens nødkopi, fordi editoren her lever.
   */
  async function signOutElsewhere(context: BrowserContext): Promise<void> {
    const other = await context.newPage()
    await other.goto('/')
    const editor = other.getByTestId('editor')
    await expect(other.getByTestId('presentation-grid').or(editor)).toBeVisible()
    if (await editor.isVisible()) {
      await expect(other.getByTestId('recovery-copy-dialog')).toHaveCount(0)
      await other.getByTestId('back-to-library').click()
    }
    await other.getByTestId('sign-out').click()
    await expect(other.getByTestId('sign-in')).toBeVisible()
    await other.close()
  }

  /** Et nytt dekk med én endring som ikke kom fram, fordi nettet falt ut. */
  async function unsavedChange(page: Page, supabase: SupabaseStub, email: string): Promise<number> {
    await page.goto('/')
    await signIn(page, supabase, email, { remember: true })
    await createFromLibrary(page, 'Uferdig')
    await waitForSaved(page)
    const stored = Number(supabase.rows('slaids_presentations')[0]?.slide_count)

    await page.route(PRESENTATIONS, (route) => route.abort('internetdisconnected'))
    await addPage(page, 'slide')
    await expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'error')
    return stored
  }

  test('logger inn igjen over editoren og lagrer det som ventet', { tag: ['@pr', '@omr-deling', '@omr-bibliotek'] }, async ({ context, page, supabase, peder }) => {
    const stored = await unsavedChange(page, supabase, peder.email)

    // Brukeren logger ut i en annen fane, og økten forsvinner også her.
    await signOutElsewhere(context)

    const resume = page.getByTestId('auth-resume')
    await expect(resume).toBeVisible()
    // Editoren står fortsatt bak innloggingen, med endringen.
    await expect(page.getByTestId('editor')).toBeAttached()
    await expect(resume.getByTestId('sign-in-email')).toHaveValue(peder.email)
    await expect(resume.getByTestId('sign-in-email')).not.toBeEditable()

    await page.unroute(PRESENTATIONS)
    supabase.cooldownSeconds = 0
    await resume.getByTestId('sign-in-send').click()
    await resume.getByTestId('sign-in-code').fill(supabase.latestCode(peder.email))

    await expect(resume).toHaveCount(0)
    await waitForSaved(page)
    expect(Number(supabase.rows('slaids_presentations')[0]?.slide_count)).toBe(stored + 1)
  })

  test('en annen konto forkaster det som venter, og ser ingenting av det', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ context, page, supabase, peder }) => {
    const other = supabase.addUser('annen@example.com')
    await unsavedChange(page, supabase, peder.email)
    await expect.poll(() => recoveryCopyCount(page)).toBeGreaterThan(0)
    await signOutElsewhere(context)

    await page.getByTestId('auth-resume').getByTestId('sign-in-switch-account').click()
    await expect(page.getByTestId('auth-resume')).toHaveCount(0)
    await expect(page.getByTestId('editor')).toHaveCount(0)
    // Brukeren forkastet endringene selv: kopien av dem blir ikke liggende igjen.
    await expect.poll(() => recoveryCopyCount(page)).toBe(0)

    supabase.cooldownSeconds = 0
    await page.unroute(PRESENTATIONS)
    await signIn(page, supabase, other.email)
    await expect(page.getByTestId('presentation-card')).toHaveCount(0)
  })

  test('tilbyr endringene igjen når fanen ble lastet på nytt før de ble lagret', { tag: ['@pr', '@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    const stored = await unsavedChange(page, supabase, peder.email)

    // Fanen lastes på nytt (eller krasjer) mens nettet fortsatt er borte.
    page.on('dialog', (dialog) => void dialog.accept())
    await page.unroute(PRESENTATIONS)
    await page.reload()

    const offer = page.getByTestId('recovery-copy-dialog')
    await expect(offer).toBeVisible()
    await expect(offer.getByTestId('recovery-copy-restore')).toBeFocused()
    await offer.getByTestId('recovery-copy-restore').click()
    await expect(offer).toHaveCount(0)
    await waitForSaved(page)
    expect(Number(supabase.rows('slaids_presentations')[0]?.slide_count)).toBe(stored + 1)

    // Når det er lagret, er nødkopien borte: neste åpning spør ikke igjen.
    await expect.poll(() => recoveryCopyCount(page)).toBe(0)
    await page.reload()
    await expect(page.getByTestId('editor')).toBeVisible()
    await expect(offer).toHaveCount(0)
  })

  test('behandler endringene som en konflikt når noen har lagret noe annet siden', { tag: ['@omr-deling', '@omr-bibliotek'] }, async ({ page, supabase, peder }) => {
    await unsavedChange(page, supabase, peder.email)
    // Mens fanen var uten nett, lagret en annen enhet en annen versjon.
    const row = supabase.rows('slaids_presentations')[0]!
    row.document = { ...(row.document as Record<string, unknown>), title: 'Endret et annet sted' }
    row.title = 'Endret et annet sted'
    row.version = Number(row.version) + 1

    page.on('dialog', (dialog) => void dialog.accept())
    await page.unroute(PRESENTATIONS)
    await page.reload()

    const conflict = page.getByTestId('save-conflict-dialog')
    await expect(conflict).toBeVisible()
    await expect(page.getByTestId('recovery-copy-dialog')).toHaveCount(0)
    await conflict.getByTestId('save-conflict-keep-copy').click()
    await expect(conflict).toHaveCount(0)

    // Begge versjonene finnes: den andre urørt, og endringene som en kopi.
    const rows = supabase.rows('slaids_presentations')
    await expect.poll(() => rows.length).toBe(2)
    const kept = rows.find((each) => each.id !== row.id)!
    expect(row.title).toBe('Endret et annet sted')
    expect(Number(kept.slide_count)).toBe(Number(row.slide_count) + 1)
    await expect.poll(() => recoveryCopyCount(page)).toBe(0)
  })
})
