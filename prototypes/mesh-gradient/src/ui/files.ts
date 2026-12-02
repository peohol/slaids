/**
 * Filer og utklippstavle: nedlasting, opplasting og kopiering.
 */

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function downloadText(text: string, filename: string): void {
  downloadBlob(new Blob([text], { type: 'application/json' }), filename)
}

/** Et filnavn uten tegn som skaper trøbbel i filsystemer. */
export function fileName(name: string, extension: string): string {
  const base = name.trim().replace(/[^\p{L}\p{N}\- _]+/gu, '').replace(/\s+/g, '-').toLowerCase() || 'gradient'
  return `${base}.${extension}`
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Reserve for nettlesere eller rammer uten tilgang til utklippstavlen.
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  }
}

export function readFile(file: File): Promise<string> {
  return file.text()
}
