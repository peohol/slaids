import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

/*
 * PDF-delen av utprøvingen (§ 14.3, etappe 1). Kjøres bare på forespørsel, mot
 * en kjørende prøveside, og aldri av `npm test`:
 *
 *   LAB_URL=http://localhost:4181/ CHROMIUM_PATH=… npx vitest run -c prototypes/card-effects/vitest.trial.config.ts
 */
export default defineConfig({
  test: {
    root: fileURLToPath(new URL('../..', import.meta.url)),
    include: ['prototypes/card-effects/*.trial.ts'],
    environment: 'node',
    testTimeout: 300_000,
  },
})
