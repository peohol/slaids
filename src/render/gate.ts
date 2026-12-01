/**
 * Felles minne for nettleserfanene i én serverinstans.
 *
 * Forhåndsvisningene til agentene og PDF-eksporten bruker den samme Chromium-
 * prosessen (`sharedBrowser`), hver i sin fane, og funksjonen har 2 GB minne
 * til sammen. Uten en felles grense kunne en stor PDF og noen forhåndsvisninger
 * startet samtidig og til sammen tatt mer enn instansen har, så alle feilet.
 *
 * Hver fane reserverer derfor et anslag over minnet den trenger før den åpnes,
 * og gir det tilbake når den er lukket. Anslagene er målt
 * (`docs/PDF_EXPORT.md`): en PDF-fane bruker om lag 200 MB pluss 35 MB per
 * million bildepiksler, et preview er én side. Den som ikke får plass, venter i
 * kø – i rekkefølge, så en stor PDF ikke sultes ut av små previews – og gir opp
 * etter en fast tid med `RenderBusyError`.
 */

/** Minnet fanene får dele, i MB. Resten av de 2 GB er Node og nettleseren selv. */
export const RENDER_MEMORY_MB = 1500

/** Ett preview: én side i fanen. */
export const PREVIEW_TAB_MB = 150

/** Hvor lenge et preview venter på plass. Et preview tar normalt et par sekunder. */
export const PREVIEW_WAIT_MS = 30_000

/** Hvor lenge en PDF venter på plass før svaret blir «prøv igjen». */
export const PDF_WAIT_MS = 15_000

/** Anslått minne for en PDF-fane med så mange dekodede bildepiksler. */
export function pdfTabMb(imagePixels: number): number {
  return 200 + (35 * Math.max(0, imagePixels)) / 1_000_000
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
   * Vent på plass til `weightMb`, høyst `waitMs`, og få tilbake funksjonen som
   * gir den fra seg. Den kan kalles flere ganger; plassen gis tilbake én gang.
   */
  enter(weightMb: number, waitMs: number): Promise<() => void>
}

export function renderGate(capacityMb: number = RENDER_MEMORY_MB): RenderGate {
  let used = 0
  const queue: Array<{ weight: number; admit: () => void }> = []

  // Slipp inn fra starten av køen så lenge det er plass.
  const drain = () => {
    while (queue.length > 0 && used + queue[0].weight <= capacityMb) queue.shift()!.admit()
  }

  return {
    enter(weightMb, waitMs) {
      // En fane som er større enn hele plassen, får den alene.
      const weight = Math.min(Math.max(0, weightMb), capacityMb)
      return new Promise((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout> | undefined
        const entry = {
          weight,
          admit: () => {
            clearTimeout(timer)
            used += weight
            let held = true
            resolve(() => {
              if (!held) return
              held = false
              used -= weight
              drain()
            })
          },
        }
        queue.push(entry)
        drain()
        if (!queue.includes(entry)) return
        const giveUp = () => {
          queue.splice(queue.indexOf(entry), 1)
          // Den som stod bak, kan ha plass nå.
          drain()
          reject(new RenderBusyError())
        }
        if (waitMs <= 0) giveUp()
        else timer = setTimeout(giveUp, waitMs)
      })
    },
  }
}
