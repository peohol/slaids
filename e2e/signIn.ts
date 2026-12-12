/**
 * Innlogging med engangskode mot den stubbede Supabase-en, slik en person gjør
 * det: skriv adressen, les koden fra «innboksen» (`SupabaseStub.outbox`) og
 * skriv den inn. Felles for testene i `supabase-auth`-prosjektet.
 */

import type { Page } from '@playwright/test'
import { expect, test as base } from './fixtures'
import { SupabaseStub, type StubUser } from './supabaseStub'

const PEDER = 'peder@example.com'

/**
 * Grunntesten med en ny stubbet Supabase per test, og Peder i den som aktiv
 * administrator (utlogget til testen logger ham inn).
 */
export const test = base.extend<{ supabase: SupabaseStub; peder: StubUser }>({
  supabase: async ({ context }, provide) => {
    const stub = new SupabaseStub()
    await stub.install(context)
    await provide(stub)
  },
  peder: async ({ supabase }, provide) => {
    await provide(supabase.addUser(PEDER, { role: 'admin' }))
  },
})

export async function requestCode(page: Page, email: string, { remember = false } = {}): Promise<void> {
  await expect(page.getByTestId('sign-in')).toBeVisible()
  await page.getByTestId('sign-in-email').fill(email)
  if (remember) await page.getByTestId('sign-in-remember').check()
  await page.getByTestId('sign-in-send').click()
  await expect(page.getByTestId('sign-in-code')).toBeVisible()
}

/** Hele flyten, fra e-postfeltet til biblioteket. */
export async function signIn(
  page: Page,
  supabase: SupabaseStub,
  email: string,
  options: { remember?: boolean } = {},
): Promise<void> {
  await requestCode(page, email, options)
  await page.getByTestId('sign-in-code').fill(supabase.latestCode(email))
  await expect(page.getByTestId('presentation-grid')).toBeVisible()
}
