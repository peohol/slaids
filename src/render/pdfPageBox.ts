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
 * Bare sideobjekter endres, og bare i deres egen ordbok: objektene finnes
 * gjennom krysshenvisningstabellen, ordboken avgrenses med strenger og
 * nøstede ordbøker tatt hensyn til, og strømdata (bilder, fonter, innhold)
 * leses aldri som tekst. Bare det Chromium (Skia) skriver, håndteres: en
 * klassisk `xref`-tabell og `MediaBox` som en direkte liste. En fil som ser
 * annerledes ut, leveres uendret.
 */

/** Hvor langt fra målet en side kan være og fortsatt regnes som avrundet. */
const ROUNDING_SLACK_PT = 2

interface Edit {
  at: number
  length: number
  replacement: string
}

export function exactPageBoxes(pdf: Uint8Array, widthPt: number, heightPt: number): Uint8Array {
  const text = Buffer.from(pdf.buffer, pdf.byteOffset, pdf.byteLength).toString('latin1')
  const xrefAt = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)?.[1] ?? NaN)
  if (!Number.isFinite(xrefAt) || !text.startsWith('xref', xrefAt)) return pdf

  // Den opprinnelige tabellen: «xref», så seksjoner med «første antall» og
  // linjer på nøyaktig 20 tegn.
  const table = /^xref\r?\n((?:\d+ \d+\r?\n(?:\d{10} \d{5} [nf][ \r]?\n?)*)+)/.exec(text.slice(xrefAt))
  if (!table) return pdf
  const offsets = [...table[0].matchAll(/(\d{10}) \d{5} n/g)].map((entry) => Number(entry[1]))

  const edits: Edit[] = []
  for (const offset of offsets) {
    const edit = pageBoxEdit(text, offset, xrefAt, widthPt, heightPt)
    if (edit === undefined) return pdf
    if (edit) edits.push(edit)
  }
  if (edits.length === 0) return pdf
  edits.sort((a, b) => a.at - b.at)

  const shiftAt = (offset: number) =>
    edits.reduce(
      (shift, edit) => (edit.at < offset ? shift + edit.replacement.length - edit.length : shift),
      0,
    )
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

/**
 * Endringen av ett objekts `MediaBox`, `null` når objektet ikke skal endres,
 * eller `undefined` når filen ikke ser ut som forventet.
 */
function pageBoxEdit(text: string, offset: number, end: number, widthPt: number, heightPt: number): Edit | null | undefined {
  const header = /^\d+ \d+ obj\s*/.exec(text.slice(offset, offset + 40))
  if (!header) return undefined
  const dictAt = offset + header[0].length
  // Bare ordbøker kan være sider; et objekt som er et tall eller en liste, er det ikke.
  if (!text.startsWith('<<', dictAt)) return null
  const dictEnd = dictionaryEnd(text, dictAt, end)
  if (dictEnd === null) return undefined
  const dict = text.slice(dictAt, dictEnd)
  if (!/\/Type\s*\/Page(?![A-Za-z0-9])/.test(topLevel(dict))) return null

  const match = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(topLevel(dict))
  if (!match) return null
  const width = Number(match[1])
  const height = Number(match[2])
  const exact = width === widthPt && height === heightPt
  const rounded = Math.abs(width - widthPt) <= ROUNDING_SLACK_PT && Math.abs(height - heightPt) <= ROUNDING_SLACK_PT
  // En side som er mindre enn sliden, kan ikke gjøres større her.
  if (exact || !rounded || width < widthPt || height < heightPt) return null
  return {
    at: dictAt + match.index,
    length: match[0].length,
    replacement: `/MediaBox [0 ${format(height - heightPt)} ${format(widthPt)} ${format(height)}]`,
  }
}

/**
 * Hvor ordboken som starter ved `at` slutter (etter `>>`), med strenger
 * (`(…)` med skråstrek-escape og nøsting) og heksstrenger (`<…>`) hoppet over.
 */
function dictionaryEnd(text: string, at: number, limit: number): number | null {
  let depth = 0
  let index = at
  while (index < limit) {
    const char = text[index]
    if (char === '(') {
      let parens = 1
      index += 1
      while (index < limit && parens > 0) {
        if (text[index] === '\\') index += 1
        else if (text[index] === '(') parens += 1
        else if (text[index] === ')') parens -= 1
        index += 1
      }
      continue
    }
    if (char === '<' && text[index + 1] === '<') {
      depth += 1
      index += 2
      continue
    }
    if (char === '>' && text[index + 1] === '>') {
      depth -= 1
      index += 2
      if (depth === 0) return index
      continue
    }
    if (char === '<') {
      const close = text.indexOf('>', index)
      if (close < 0 || close >= limit) return null
      index = close + 1
      continue
    }
    index += 1
  }
  return null
}

/**
 * Ordboken med strenger og nøstede ordbøker blanket ut, så bare dens egne
 * nøkler kan treffes. Lengden er den samme, så posisjoner gjelder fortsatt.
 */
function topLevel(dict: string): string {
  let out = ''
  let depth = 0
  for (let index = 0; index < dict.length; index += 1) {
    const char = dict[index]
    if (char === '(') {
      const start = index
      let parens = 1
      index += 1
      while (index < dict.length && parens > 0) {
        if (dict[index] === '\\') index += 1
        else if (dict[index] === '(') parens += 1
        else if (dict[index] === ')') parens -= 1
        index += 1
      }
      index -= 1
      out += ' '.repeat(index - start + 1)
      continue
    }
    if (char === '<' && dict[index + 1] === '<') {
      depth += 1
      out += depth === 1 ? '<<' : '  '
      index += 1
      continue
    }
    if (char === '>' && dict[index + 1] === '>') {
      out += depth === 1 ? '>>' : '  '
      depth -= 1
      index += 1
      continue
    }
    out += depth === 1 ? char : ' '
  }
  return out
}

function format(value: number): string {
  return String(Math.round(value * 1000) / 1000)
}
