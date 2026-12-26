/**
 * Delingssiden, bygget til én fil for Vercel av samme grunn som agent-API-et
 * (se `vite.agent-api.config.ts`). Må bygges etter appen, fordi den baker inn
 * `dist/index.html`.
 */

import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    ssr: 'src/server/share/index.ts',
    outDir: 'src/server/generated',
    emptyOutDir: false,
    // Ikonene i `public/` hører til siden, ikke til serverfunksjonen.
    copyPublicDir: false,
    target: 'node20',
    minify: false,
    rollupOptions: {
      output: { format: 'es', entryFileNames: 'sharePage.js' },
    },
  },
})
