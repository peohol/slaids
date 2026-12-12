/**
 * Fanestilen med gjennomsiktig innhold (§ 14.3, etappe 1), tegnet på
 * prøvesiden (`prototypes/card-effects`) med appens egen slidetegner: effektene
 * kan ennå ikke slås på i appen.
 *
 * En fane går én hjørneradius ned bak kortets innhold, og holder minst én
 * hjørneradius fra innholdets kanter. Er innholdet gjennomsiktig, skal fanens
 * farge likevel ikke synes gjennom det som en stripe – heller ikke når fanen
 * selv er heldekkende – og fanens silhuett, høyde og tekstplass skal være som
 * for en heldekkende fane. Prøves for alle justeringer, kort og fullbredde
 * tittel, med og uten uskarphet, ved en brøkdels skala.
 */

import { expect, test, type Page } from './fixtures'
import { decodePng, type Bitmap } from './png'

/** Brøkdels skala: sliden tegnes på halve piksler, slik den ofte gjør på skjermen. */
const SCALE = 0.73

/** Kortenes hjørneradius i slidens koordinater (`CARD_RADIUS`). */
const RADIUS = 14

interface LabCase {
  /** Innholdets dekkevne og uskarphet. */
  o: number
  b: number
  /** Tittelens dekkevne og uskarphet. */
  to?: number
  tb?: number
  wide: boolean
}

async function openLab(page: Page, c: LabCase): Promise<void> {
  const query = new URLSearchParams({
    bg: 'color',
    style: 'tab',
    cards: '3',
    kinds: 'titled',
    // Kort nr. 1, 2 og 3 får venstre, midtstilt og høyre tittel.
    align: 'mixed',
    o: String(c.o),
    b: String(c.b),
    to: String(c.to ?? 1),
    tb: String(c.tb ?? 0),
    scale: String(SCALE),
    bare: '1',
  })
  if (c.wide) query.set('wide', '1')
  // Fontene hentes etter at sliden er tegnet; `fonts.ready` alene kan svare før
  // hentingen har begynt.
  await page.goto(`/?${query}`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => '__lab' in window)
  await page.evaluate(() => document.fonts.ready)
  // All tekst skjules, så bare flatene sammenlignes: på GitHub-runneren kunne
  // tekst avvike mellom to innlastinger, og det sier ingenting om fanens form.
  // Tittelens plass måles fortsatt (`visibility` endrer ikke oppsettet).
  await page.addStyleTag({
    content: '.slide-title, .card-body .subfields, .card-header .rich-doc--title { visibility: hidden }',
  })
}

interface CardGeometry {
  header: DOMRect
  body: DOMRect
  title: DOMRect
}

async function cards(page: Page): Promise<CardGeometry[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('.zone-content--titled')].map((card) => ({
      header: card.querySelector('.card-header')!.getBoundingClientRect().toJSON(),
      body: card.querySelector('.card-body')!.getBoundingClientRect().toJSON(),
      title: card.querySelector('.card-header .rich-doc--title')!.getBoundingClientRect().toJSON(),
    })),
  )
}

async function shot(page: Page): Promise<Bitmap> {
  return decodePng(await page.screenshot())
}

const distance = (a: readonly number[], b: readonly number[]) => Math.max(...[0, 1, 2].map((i) => Math.abs(a[i] - b[i])))

/**
 * Piksler der et 2 × 2-utsnitt avviker mer enn 16 nivåer i hver piksel, og
 * rektangelet de ligger i (for feilmeldingen).
 */
function thickDifferences(a: Bitmap, b: Bitmap): { count: number; within: string } {
  const differs = (x: number, y: number) => distance(a.at(x, y), b.at(x, y)) > 16
  let count = 0
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  for (let y = 0; y + 1 < a.height; y += 1)
    for (let x = 0; x + 1 < a.width; x += 1)
      if (differs(x, y) && differs(x + 1, y) && differs(x, y + 1) && differs(x + 1, y + 1)) {
        count += 1
        box.left = Math.min(box.left, x)
        box.top = Math.min(box.top, y)
        box.right = Math.max(box.right, x)
        box.bottom = Math.max(box.bottom, y)
      }
  return { count, within: count ? `x ${box.left}–${box.right}, y ${box.top}–${box.bottom}` : 'ingen' }
}

test.describe('fanen over gjennomsiktig innhold', () => {
  test('en heldekkende fane synes ikke gjennom gjennomsiktig innhold, i alle justeringer og bredder', { tag: '@omr-tema' }, async ({ page }) => {
    const r = RADIUS * SCALE
    for (const o of [0, 0.5])
      for (const b of [0, 20])
        for (const wide of [false, true]) {
          const name = `innhold ${o}/${b} px, ${wide ? 'fullbredde' : 'kort'} tittel`
          await openLab(page, { o, b, wide })
          const geometry = await cards(page)
          expect(geometry, name).toHaveLength(3)
          const image = await shot(page)
          for (const [index, { header, body }] of geometry.entries()) {
            // Rett under fanen, innenfor den hjørneradiusen fanen før gikk ned bak
            // innholdet, mot lenger ned i det samme innholdet. Fanens skygge faller
            // litt på det første punktet; fanens farge ville gitt et stort avvik.
            const x = Math.round(header.left + header.width / 2)
            const under = image.at(x, Math.round(body.top + r / 2))
            const below = image.at(x, Math.round(body.top + 3 * r))
            expect(distance(under, below), `${name}, kort ${index + 1}: ${under} mot ${below}`).toBeLessThan(28)
          }
        }
  })

  test('fanens silhuett, høyde og tekstplass er de samme som for en heldekkende fane', { tag: '@omr-tema' }, async ({ page }) => {
    for (const wide of [false, true]) {
      // Referansen: alt heldekkende, tegnet akkurat som før.
      await openLab(page, { o: 1, b: 0, wide })
      const before = await cards(page)
      const opaque = await shot(page)
      // Så godt som heldekkende innhold: fanen tegnes med lag, men alt skal se likt ut.
      for (const title of [
        { to: 1, tb: 0 },
        { to: 0.999, tb: 0 },
      ]) {
        const name = `${wide ? 'fullbredde' : 'kort'} tittel, tittel ${title.to}`
        await openLab(page, { o: 0.999, b: 0, wide, ...title })
        const after = await cards(page)
        expect(await page.locator('.card-header.surface--layered').count(), name).toBe(3)
        for (const [index, card] of after.entries()) {
          for (const part of ['header', 'title'] as const) {
            for (const side of ['left', 'right', 'top'] as const) {
              expect(card[part][side], `${name}, kort ${index + 1}, ${part}.${side}`).toBeCloseTo(before[index][part][side], 1)
            }
          }
          // Tekstplassen er den samme; fanens egen boks slutter ved innholdets overkant.
          expect(card.title.height, `${name}, kort ${index + 1}`).toBeCloseTo(before[index].title.height, 1)
          expect(card.header.bottom, `${name}, kort ${index + 1}`).toBeCloseTo(card.body.top, 1)
          // Fanen står aldri inn over innholdets avrundede hjørner: minst én
          // hjørneradius fra hver kant, og nøyaktig én når tittelen fyller den.
          const r = RADIUS * SCALE
          const margins = [card.header.left - card.body.left, card.body.right - card.header.right]
          for (const margin of margins) expect(margin, `${name}, kort ${index + 1}`).toBeGreaterThan(r - 0.1)
          if (wide) expect(Math.min(...margins), `${name}, kort ${index + 1}`).toBeCloseTo(r, 0)
        }
        // En flate med lag settes sammen for seg, så kantutjevningen langs hver
        // kant kan lande én piksel annerledes ved en brøkdels skala. Bare avvik
        // som er minst to piksler tykke på begge ledd (2 × 2) telles: en feil
        // høyde, en fane inn over innholdets hjørner eller en stripe er det.
        const thick = thickDifferences(opaque, await shot(page))
        expect(thick.count, `${name}: ${thick.within}`).toBeLessThan(24)
      }
    }
  })
})
