/**
 * Ytelsesmålingene for nøkkelbilder (`docs/KEYFRAMES_QA.md`, «Ytelse»).
 *
 * Et eget oppsett, så målingene aldri kjøres av den vanlige suiten eller i CI:
 * tidene sier bare noe når før og etter måles på samme maskin. Appen, bygget
 * og nettleseren er de samme som i `playwright.config.ts`.
 *
 *   npx playwright test -c e2e/ytelse
 */

import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'
import base from '../../playwright.config'

const root = fileURLToPath(new URL('../..', import.meta.url))
const [app] = [base.webServer ?? []].flat()

export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: /\.maaling\.ts$/,
  outputDir: `${root}test-results`,
  // Én om gangen: to nettlesere samtidig ville målt hverandre.
  workers: 1,
  timeout: 300_000,
  // Et spor tar opp hvert steg og ville vært det meste av det som ble målt.
  use: { ...base.use, trace: 'off', screenshot: 'off' },
  projects: [{ name: 'ytelse' }],
  webServer: { ...app, cwd: root },
})
