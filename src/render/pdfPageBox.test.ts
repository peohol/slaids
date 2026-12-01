// @vitest-environment node
/**
 * Sidemålene i en PDF fra Chromium settes til slidens nøyaktige mål, og filen
 * er fortsatt gyldig: hver oppføring i krysshenvisningstabellen peker på sitt
 * eget objekt etter at teksten foran er blitt lengre.
 */

import { describe, expect, it } from 'vitest'
import { exactPageBoxes } from './pdfPageBox'

/** Et bilde hvis bytes tilfeldigvis inneholder en `MediaBox`, som i en JPEG-kommentar. */
const DECOY = '\xff\xd8\xff\xfe /Type /Page /MediaBox [0 0 1200 675.12] \x00\x01\xff\xd9'

/** En liten PDF med en klassisk `xref`-tabell, slik Skia skriver dem. */
function pdfWith(boxes: string[]): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${boxes.length} /Kids [${boxes.map((_, index) => `${index + 3} 0 R`).join(' ')}] >>`,
    ...boxes.map((box) => `<< /Type /Page /Parent 2 0 R /MediaBox [${box}] /Resources << /XObject << /Im1 ${boxes.length + 4} 0 R >> >> >>`),
    '<< /Producer (Skia/PDF /MediaBox [0 0 1200 675.12]) >>',
    `<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /Filter /DCTDecode /Length ${DECOY.length} >>\nstream\n${DECOY}\nendstream`,
  ]
  let text = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((object, index) => {
    offsets.push(text.length)
    text += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xrefAt = text.length
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  text += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length - 1} 0 R >>\nstartxref\n${xrefAt}\n%%EOF`
  return new Uint8Array(Buffer.from(text, 'latin1'))
}

function read(pdf: Uint8Array): string {
  return Buffer.from(pdf).toString('latin1')
}

/** Hver `n`-oppføring peker på `N 0 obj`, og `startxref` på tabellen. */
function expectValidXref(text: string): void {
  const xrefAt = Number(/startxref\s+(\d+)\s+%%EOF$/.exec(text)?.[1])
  expect(text.startsWith('xref', xrefAt)).toBe(true)
  const entries = [...text.slice(xrefAt).matchAll(/(\d{10}) \d{5} n/g)]
  expect(entries.length).toBeGreaterThan(0)
  entries.forEach(([, offset], index) => {
    expect(text.startsWith(`${index + 1} 0 obj`, Number(offset))).toBe(true)
  })
}

describe('nøyaktige sidemål', () => {
  it('flytter Chromiums avrundede papirkant ut av siden og regner om tabellen', () => {
    const fixed = read(exactPageBoxes(pdfWith(['0 0 1200 675.12', '0 0 1200 675.12']), 1200, 675))
    expect(fixed.match(/\/MediaBox \[0 0.12 1200 675.12\]/g)).toHaveLength(2)
    expectValidXref(fixed)
  })

  it('endrer bare sidenes egne ordbøker, aldri strenger eller bildedata', () => {
    const fixed = read(exactPageBoxes(pdfWith(['0 0 1200 675.12']), 1200, 675))
    expect(fixed).toContain(`stream\n${DECOY}\nendstream`)
    expect(fixed).toContain('(Skia/PDF /MediaBox [0 0 1200 675.12])')
    expect(fixed.match(/\/MediaBox \[0 0.12 1200 675.12\]/g)).toHaveLength(1)
    expectValidXref(fixed)
  })

  it('lar en fil som allerede stemmer, være i fred', () => {
    const exact = pdfWith(['0 0 1200 675'])
    expect(exactPageBoxes(exact, 1200, 675)).toBe(exact)
  })

  it('rører ikke sider i et helt annet format, eller sider som er for små', () => {
    for (const box of ['0 0 595 842', '0 0 1200 673.92']) {
      const other = pdfWith([box])
      expect(exactPageBoxes(other, 1200, 675)).toBe(other)
    }
  })

  it('leverer en fil uten klassisk tabell uendret', () => {
    const stream = new Uint8Array(Buffer.from('%PDF-1.5\n1 0 obj << /MediaBox [0 0 1200 675.12] >> endobj\nstartxref\n999\n%%EOF', 'latin1'))
    expect(exactPageBoxes(stream, 1200, 675)).toBe(stream)
  })
})
