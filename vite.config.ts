import { defineConfig, type ViteUserConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { appVersionPlugin } from './scripts/appVersionPlugin'
import { fileURLToPath, URL } from 'node:url'

/*
 * Hvilke app-origins avspillingsverten godtar (§ 26.1, 1A.0; leses av
 * `allowedAppOrigins` i `src/video/playerOrigin.ts`): listen fra miljøet og
 * `.env.production`, pluss Vercels adresser for denne utrullingen. Verten og
 * appen bygges sammen, så en forhåndsvisning godtar sin egen app og ingen
 * andres. Skrevet inn i miljøet før Vite leser det.
 */
function videoAppOrigins(mode: string): string {
  const configured = loadEnv(mode, process.cwd(), 'VITE_VIDEO_APP_ORIGINS').VITE_VIDEO_APP_ORIGINS
  const deployment = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
    .filter(Boolean)
    .map((host) => `https://${host}`)
  return [configured, ...deployment].filter(Boolean).join(',')
}

export default defineConfig(({ mode }) => {
  process.env.VITE_VIDEO_APP_ORIGINS = videoAppOrigins(mode)
  return CONFIG
})

const CONFIG: ViteUserConfig = {
  // Versjonsmerket lar en åpen fane oppdage en nyere utrulling (sak #261).
  plugins: [react(), appVersionPlugin()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  /*
   * To sider: appen, og avspillingsverten for video (§ 26.1), som bare skal
   * lastes fra en egen origin. Den deler ingen kode med appen utover
   * meldingsprotokollen i `src/video/protocol.ts`.
   */
  build: {
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        videoPlayer: fileURLToPath(new URL('./video-player.html', import.meta.url)),
      },
    },
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  test: {
    globals: true,
    // The headless preview inlines the app's own stylesheets with `?inline`
    // (see `src/render/styles.ts`). Without this Vitest hands back an empty
    // string for a CSS import, which would make every preview test pass
    // against an unstyled slide — the one thing the preview must not be.
    css: true,
    setupFiles: ['./vitest.setup.ts'],
    // Vitest bruker som standard én arbeider færre enn antall kjerner. På CI
    // venter hovedprosessen mest, og én arbeider per kjerne var målbart raskere
    // (om lag 10 % på fire kjerner). Lokalt beholdes standarden, så maskinen
    // ikke blir tregere å bruke under `vitest` i watch-modus.
    ...(process.env.CI ? { maxWorkers: '100%' } : {}),
    // Miljøet følger filendelsen, så nye tester havner riktig uten en liste her:
    // `*.test.tsx` kjører i jsdom, `*.test.ts` i Node. Å bygge et jsdom-vindu
    // koster mer enn mange av testene selv, så tester uten DOM slipper det. En
    // `.ts`-test som trenger DOM, sier det selv med `// @vitest-environment
    // jsdom` øverst i filen. Glemmer den det, feiler den høylytt: se vakten i
    // `vitest.setup.ts`.
    projects: [
      { extends: true, test: { name: 'dom', environment: 'jsdom', include: testFiles('tsx') } },
      { extends: true, test: { name: 'node', environment: 'node', include: testFiles('ts') } },
    ],
  },
}

/**
 * Testfilene med den gitte endelsen under hver rot.
 *
 * The Edge Function's rules are the public security model, so they are
 * covered like everything else. Only the pure module is reachable from here;
 * its Deno entry point is not, and does not need to be.
 */
function testFiles(extension: 'ts' | 'tsx'): string[] {
  return ['src', 'supabase/functions', 'supabase/tests', 'scripts', 'prototypes'].map(
    (root) => `${root}/**/*.test.${extension}`,
  )
}
