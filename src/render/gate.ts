/**
 * Hvem som får gjøre tungt arbeid i nettleseren i én serverinstans.
 *
 * Forhåndsvisningene til agentene og PDF-eksporten bruker den samme Chromium-
 * prosessen (`sharedBrowser`), og funksjonen har 2 GB minne til sammen. En
 * PDF kan alene bruke over 1 GB (`docs/PDF_EXPORT.md`), og et preview henter
 * filer og bygger dokumentet sitt før nettleseren får det. Så lenge
 * PDF-eksporten er en prøve, er regelen enkel og streng heller enn fintilpasset:
 *
 *  - en PDF arbeider alene: ingen forhåndsvisning henter filer, bygger markup
 *    eller tegner mens den pågår, og den starter ikke før alle previews er ferdige;
 *  - forhåndsvisninger kan arbeide side om side, høyst `PREVIEW_CONCURRENCY`;
 *  - plassen tas *før* filene hentes og dokumentet bygges, ikke først når
 *    nettleseren skal tegne, så det som venter, holder ingenting stort i minnet;
 *  - køen går i rekkefølge, så en PDF ikke sultes ut av en strøm av previews, og
 *    den er kort (`MAX_WAITING`): den som ikke får plass i køen, eller ikke
 *    slipper inn innen ventetiden, får `RenderBusyError` – «prøv igjen» – før
 *    noe tungt er gjort.
 */

export type RenderWork = 'preview' | 'pdf'

/** Forhåndsvisninger som kan tegnes samtidig når ingen PDF pågår. */
export const PREVIEW_CONCURRENCY = 3

/** Forespørsler som kan vente i kø. Flere avvises straks. */
export const MAX_WAITING = 6

/** Hvor lenge hver slags arbeid venter på plass. Et preview tar normalt et par sekunder. */
export const RENDER_WAIT_MS: Readonly<Record<RenderWork, number>> = {
  preview: 30_000,
  pdf: 15_000,
}

/** Ingen plass innen ventetiden. Et nytt forsøk om litt kan lykkes. */
export class RenderBusyError extends Error {
  constructor() {
    super('Serveren tegner andre presentasjoner akkurat nå. Prøv igjen om litt.')
    this.name = 'RenderBusyError'
  }
}

export interface RenderGate {
  /**
   * Vent på plass til arbeidet, og få tilbake funksjonen som gir den fra seg.
   * Den kan kalles flere ganger; plassen gis tilbake én gang.
   */
  enter(work: RenderWork, waitMs?: number): Promise<() => void>
}

export interface RenderGateLimits {
  previews?: number
  waiting?: number
}

export function renderGate(limits: RenderGateLimits = {}): RenderGate {
  const maxPreviews = Math.max(1, limits.previews ?? PREVIEW_CONCURRENCY)
  const maxWaiting = Math.max(0, limits.waiting ?? MAX_WAITING)
  let previews = 0
  let pdf = false
  const queue: Array<{ work: RenderWork; admit: () => void }> = []

  const fits = (work: RenderWork) => !pdf && (work === 'pdf' ? previews === 0 : previews < maxPreviews)

  // Slipp inn fra starten av køen så lenge den første får plass.
  const drain = () => {
    while (queue.length > 0 && fits(queue[0].work)) queue.shift()!.admit()
  }

  return {
    enter(work, waitMs = RENDER_WAIT_MS[work]) {
      return new Promise((resolve, reject) => {
        const entry = {
          work,
          timer: undefined as ReturnType<typeof setTimeout> | undefined,
          admit: () => {
            clearTimeout(entry.timer)
            if (work === 'pdf') pdf = true
            else previews += 1
            let held = true
            resolve(() => {
              if (!held) return
              held = false
              if (work === 'pdf') pdf = false
              else previews -= 1
              drain()
            })
          },
        }
        if (queue.length === 0 && fits(work)) {
          entry.admit()
          return
        }
        if (queue.length >= maxWaiting || waitMs <= 0) {
          reject(new RenderBusyError())
          return
        }
        queue.push(entry)
        entry.timer = setTimeout(() => {
          queue.splice(queue.indexOf(entry), 1)
          // Den som stod bak, kan ha plass nå.
          drain()
          reject(new RenderBusyError())
        }, waitMs)
      })
    },
  }
}
