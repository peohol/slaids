/**
 * PDF med søkbar tekst, tegnet på Slaids' server (prøveversjon).
 *
 * Serveren skriver ut dekket med den samme renderingen som forhåndsvisningene
 * (`src/server/export/pdf.ts`). Her bestilles bare filen. Lykkes det ikke, sier
 * `ServerPdfError` hvorfor, og kalleren lager PDF-en i nettleseren som før.
 */

import { PDF_EXPORT_PATH } from '../../routing'
import { sessionAccessToken } from '../../supabase/client'

/** Lengre enn serverens egen tidsgrense, så serverens feil kommer først. */
const SERVER_PDF_TIMEOUT_MS = 310_000

export class ServerPdfError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'ServerPdfError'
    this.code = code
  }
}

export interface ServerPdfOptions {
  accessToken?: () => Promise<string | null>
  fetch?: typeof globalThis.fetch
}

export interface ServerPdf {
  blob: Blob
  pageCount: number
  /** `false` når en font ikke kunne bygges inn og en reservefont ble brukt. */
  fontsReady: boolean
}

export async function requestServerPdf(presentationId: string, options: ServerPdfOptions = {}): Promise<ServerPdf> {
  const token = await (options.accessToken ?? sessionAccessToken)()
  if (!token) throw new ServerPdfError('UNAUTHENTICATED', 'Du er ikke logget inn.')
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis)

  let response: Response
  try {
    response = await fetchImpl(PDF_EXPORT_PATH, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ presentationId }),
      signal: AbortSignal.timeout(SERVER_PDF_TIMEOUT_MS),
    })
  } catch {
    throw new ServerPdfError('NETWORK', 'Fikk ikke kontakt med serveren.')
  }

  if (!response.ok || response.headers.get('content-type') !== 'application/pdf') {
    const envelope = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null
    throw new ServerPdfError(
      envelope?.error?.code ?? `HTTP_${response.status}`,
      envelope?.error?.message ?? 'Serveren svarte ikke med en PDF.',
    )
  }
  return {
    blob: await response.blob(),
    pageCount: Number(response.headers.get('x-slaids-pdf-pages') ?? 0),
    fontsReady: response.headers.get('x-slaids-pdf-fonts-ready') !== 'false',
  }
}

export type ExportedPdf =
  | { kind: 'searchable'; blob: Blob; fontsReady: boolean }
  | { kind: 'raster'; blob: Blob; fallbackReason?: string }

/**
 * PDF med søkbar tekst når den er bedt om, ellers – eller når serveren ikke
 * leverer, uansett grunn – PDF-en fra nettleseren. Grunnen følger med, så
 * brukeren får vite hvorfor filen ble en annen enn den valgte.
 */
export async function exportPdfWithFallback(options: {
  searchable: boolean
  server: () => Promise<ServerPdf>
  raster: () => Promise<Blob>
}): Promise<ExportedPdf> {
  if (!options.searchable) return { kind: 'raster', blob: await options.raster() }
  let fallbackReason: string
  try {
    const pdf = await options.server()
    return { kind: 'searchable', blob: pdf.blob, fontsReady: pdf.fontsReady }
  } catch (error) {
    fallbackReason = error instanceof Error ? error.message : 'ukjent feil'
  }
  return { kind: 'raster', blob: await options.raster(), fallbackReason }
}
