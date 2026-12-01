/**
 * Nøyaktige sidemål i en PDF fra Chromium.
 *
 * Chromium runder papirstørrelsen til sitt eget rutenett. En side på 1600 × 900
 * CSS-piksler skal være 1200 × 675 punkter, men blir 1200 × 675,12: siden får en
 * hvit stripe på 0,16 px nederst, og sideforholdet blir ikke helt 16:9. Det
 * finnes ingen CSS-størrelse som unngår det (de nærmeste er 673,92 og 675,12).
 *
 * Innholdet står øverst på siden og er klippet ved slidens kant, så stripen er
 * ren papirflate. Her settes sidens `MediaBox` til nøyaktig slidens mål, med
 * stripen utenfor. Ingenting tegnes om, og ingenting skaleres. Fordi teksten i
 * sideobjektet blir lengre, flyttes objektene bak, og krysshenvisningstabellen
 * (`xref`) regnes om fra Chromiums egen tabell.
 *
 * Bare det Chromium (Skia) skriver, håndteres: en klassisk `xref`-tabell og
 * `MediaBox` som en direkte liste. En fil som ser annerledes ut, leveres uendret.
 */

/** Hvor langt fra målet en side kan være og fortsatt regnes som avrundet. */
const ROUNDING_SLACK_PT = 2

export function exactPageBoxes(pdf: Uint8Array, widthPt: number, heightPt: number): Uint8Array {
  const text = Buffer.from(pdf.buffer, pdf.byteOffset, pdf.byteLength).toString('latin1')
  const xrefAt = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)?.[1] ?? NaN)
  if (!Number.isFinite(xrefAt) || !text.startsWith('xref', xrefAt)) return pdf

  const edits: Array<{ at: number; length: number; replacement: string }> = []
  for (const match of text.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)) {
    const width = Number(match[1])
    const height = Number(match[2])
    const exact = width === widthPt && height === heightPt
    const rounded = Math.abs(width - widthPt) <= ROUNDING_SLACK_PT && Math.abs(height - heightPt) <= ROUNDING_SLACK_PT
    // En side som er mindre enn sliden, kan ikke gjøres større her.
    if (exact || !rounded || width < widthPt || height < heightPt) continue
    edits.push({
      at: match.index,
      length: match[0].length,
      replacement: `/MediaBox [0 ${format(height - heightPt)} ${format(widthPt)} ${format(height)}]`,
    })
  }
  if (edits.length === 0) return pdf

  const shiftAt = (offset: number) =>
    edits.reduce(
      (shift, edit) => (edit.at < offset ? shift + edit.replacement.length - edit.length : shift),
      0,
    )

  // Den opprinnelige tabellen: «xref», så seksjoner med «første antall» og
  // linjer på nøyaktig 20 tegn.
  const table = /^xref\r?\n((?:\d+ \d+\r?\n(?:\d{10} \d{5} [nf][ \r]?\n?)*)+)/.exec(text.slice(xrefAt))
  if (!table) return pdf
  const rebuilt = table[0].replace(/(\d{10}) (\d{5}) n/g, (_, offset: string, generation: string) =>
    `${String(Number(offset) + shiftAt(Number(offset))).padStart(10, '0')} ${generation} n`,
  )

  let body = ''
  let cursor = 0
  for (const edit of edits) {
    body += text.slice(cursor, edit.at) + edit.replacement
    cursor = edit.at + edit.length
  }
  body += text.slice(cursor, xrefAt)
  const trailer = text.slice(xrefAt + table[0].length).replace(
    /startxref\s+\d+/,
    `startxref\n${xrefAt + shiftAt(xrefAt)}`,
  )
  return new Uint8Array(Buffer.from(body + rebuilt + trailer, 'latin1'))
}

function format(value: number): string {
  return String(Math.round(value * 1000) / 1000)
}
