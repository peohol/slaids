/**
 * Vite-tillegg som merker hvert bygg med en versjon (sak #261).
 *
 * Versjonen regnes ut fra navnene på alle filene bygget lager. Vite gir hver
 * fil et navn etter innholdet, så versjonen endres når, og bare når, noe
 * nettleseren laster er endret. Et nytt bygg som bare endrer serveren, gir
 * derfor ingen beskjed om ny versjon til åpne faner, mens en endring i en fil
 * som lastes senere (en arbeider eller en modul som hentes ved behov) gjør det.
 *
 * Versjonen havner både i HTML-siden (`<meta>`) og i `version.json`; appen
 * sammenligner de to (`src/state/appVersion.ts`). Gjelder bare bygg: under
 * utvikling finnes ingen `<meta>`, og appen sjekker da ingenting.
 */

import { createHash } from 'node:crypto'
import type { Plugin } from 'vite'
import { APP_VERSION_FILE, APP_VERSION_META, type AppVersionFile } from '../src/state/appVersionFile'

/** Versjonen for et bygg med disse filnavnene. Uavhengig av rekkefølgen. */
export function appVersionOf(fileNames: Iterable<string>): string {
  const names = [...fileNames].filter((name) => !name.endsWith('.html') && name !== APP_VERSION_FILE)
  return createHash('sha256').update([...new Set(names)].sort().join('\n')).digest('hex').slice(0, 16)
}

export function appVersionPlugin(): Plugin {
  let version: string | null = null
  return {
    name: 'slaids-app-version',
    apply: 'build',
    transformIndexHtml: {
      // Etter Vites egen behandling, så bunten er komplett, også arbeidere og
      // moduler som lastes ved behov.
      order: 'post',
      handler(_html, context) {
        if (!context.bundle) return []
        version ??= appVersionOf(Object.keys(context.bundle))
        return [{ tag: 'meta', attrs: { name: APP_VERSION_META, content: version }, injectTo: 'head' }]
      },
    },
    generateBundle(_options, bundle) {
      // Samme verdi som i HTML-en; regnes ut her om ingen HTML-side gjorde det.
      version ??= appVersionOf(Object.keys(bundle))
      const content: AppVersionFile = { version }
      this.emitFile({ type: 'asset', fileName: APP_VERSION_FILE, source: `${JSON.stringify(content)}\n` })
    },
  }
}
