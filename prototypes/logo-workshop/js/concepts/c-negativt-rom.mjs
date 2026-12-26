import { halfTurn, path, polygon, rect } from '../geometry/shapes.mjs'
import { control, gap } from './controls.mjs'

/** To soner som griper inn i hverandre. Mellomrommet mellom dem er S-en. */
const interlocked = (w, h, g, x, y) => {
  const e = g / 2
  const m = w / 2
  // Punktene på midtlinjen er med for at sonen skal kunne brettes der (C07).
  return [
    [0, 0], [m, 0], [w, 0], [w, y - e], [m, y - e], [x - e, y - e],
    [x - e, h / 2 + e], [m, h / 2 + e], [w - x - e, h / 2 + e], [w - x - e, h - y - e], [m, h - y - e], [0, h - y - e],
  ]
}

/**
 * Hvor en S med runde svinger dekker en vannrett linje. Gir [fra, til], eller
 * null over og under bokstaven.
 */
function sSpan(y, { x0, y0, x1, y1, t }) {
  if (y < y0 || y > y1) return null
  const middle = (y0 + y1) / 2
  // Nedre halvdel er øvre halvdel dreid en halv omdreining.
  if (y > middle + t / 2) {
    const [from, to] = sSpan(y0 + y1 - y, { x0, y0, x1, y1, t })
    return [x0 + x1 - to, x0 + x1 - from]
  }
  const outer = (y1 - y0 + t) / 4
  const inner = outer - t
  const reach = (r, cy) => Math.sqrt(Math.max(0, r * r - (y - cy) ** 2))
  const upper = y0 + outer
  const left = x0 + outer - reach(outer, upper)
  if (y < y0 + t) return [left, x1]
  if (y > middle - t / 2) return [left, x1 - outer + reach(outer, y1 - outer)]
  return [left, x0 + outer - reach(inner, upper)]
}

export default [
  {
    id: 'C01',
    name: 'Mellomrommet',
    idea: 'To like soner griper inn i hverandre. Det eneste som skiller dem, er Slaids’ faste mellomrom, og det tegner en S.',
    strengths: 'Selve produktprinsippet er logoen: avstanden er budskapet. Fungerer som ferdig app-ikon.',
    weaknesses: 'Linjen må være bred nok for å overleve i 16 px. Kan minne om en labyrint for den som ikke ser S-en.',
    controls: [
      gap(20, 8, 40),
      control('x', 'S-ens bredde', 62, 36, 92),
      control('y', 'S-ens høyde', 62, 36, 84),
      control('r', 'Svingradius', 0, 0, 40),
    ],
    draw({ g, x, y, r }) {
      const zone = interlocked(240, 240, g, x, y)
      const wide = r ? r + g / 2 : 0
      const tight = Math.max(0, r - g / 2)
      const radii = [0, 0, 0, 0, 0, wide, wide, 0, tight, tight, 0, 0]
      return [polygon(zone, radii), polygon(halfTurn(zone, [120, 120]), radii)]
    },
  },
  {
    id: 'C02',
    name: 'Integralet',
    idea: 'Integraltegnet er en lang S. Her er det mellomrommet mellom to soner: to deler som summeres til en helhet.',
    strengths: 'Bare to flater og én linje. Knytter bokstaven til matematikken på en måte de fleste kan oppdage selv.',
    weaknesses: 'S-en er subtil. Kan også leses som en vei, en kurve i en graf eller et håndtrykk.',
    controls: [gap(22, 8, 44), control('y', 'Endenes høyde', 44, 28, 84), control('r', 'Svingradius', 44, 0, 74)],
    draw({ g, y, r }) {
      const e = g / 2
      const zone = [[0, 0], [240, 0], [240, y - e], [120 - e, y - e], [120 - e, 240 - y - e], [0, 240 - y - e]]
      const radii = [0, 0, 0, r ? r + e : 0, Math.max(0, r - e), 0]
      return [polygon(zone, radii), polygon(halfTurn(zone, [120, 120]), radii)]
    },
  },
  {
    id: 'C03',
    name: 'Utstansingen',
    idea: 'S-en er aldri tegnet. Fire flater viser bare det som er igjen rundt den, og øyet gjør resten.',
    strengths: 'Stor og tydelig S med kraftig figur og grunn. De fire flatene er pene som egen komposisjon.',
    weaknesses: 'De to små hjørnene er spisse og må forenkles i trykk og brodering. På flere bakgrunner samtidig mister den S-en.',
    controls: [
      control('t', 'S-ens tykkelse', 50, 28, 76),
      control('w', 'Bredde', 208, 160, 260),
      control('c', 'Hjørnenes størrelse', 1, 0, 1, 0.02),
    ],
    draw({ t, w, c }) {
      const h = 240
      const outer = (h + t) / 4
      const inner = outer - t
      const top = (h - t) / 2
      const upper = path([w, t]).line(outer, t)
      const lower = path([0, h - t]).line(w - outer, h - t)
      const flats = [
        upper.arc(inner, outer, top, 0).line(w - outer, top).arc(outer, w, top + outer, 1).close(),
        lower.arc(inner, w - outer, h - top, 0).line(outer, h - top).arc(outer, 0, h - top - outer, 1).close(),
      ]
      // Hjørnene krymper mot spissen, langs samme bue.
      const corner = outer * c
      if (corner < 4) return flats
      return [
        ...flats,
        path([0, 0]).line(corner, 0).arc(corner, 0, corner, 0).close(),
        path([w, h]).line(w - corner, h).arc(corner, w, h - corner, 0).close(),
      ]
    },
  },
  {
    id: 'C04',
    name: 'Kontraskift',
    idea: 'Den samme S-en krysser en grense. På venstre side er den form, på høyre side er den fravær av form.',
    strengths: 'Positivt og negativt rom i ett bilde, med stor visuell energi og en egen silhuett.',
    weaknesses: 'Den loddrette kanten kan gi et drag av dollartegn. Smalere enn de fleste app-ikoner.',
    controls: [
      control('t', 'S-ens tykkelse', 37, 22, 50),
      control('r', 'Svingradius', 47, 0, 47),
      control('p', 'Feltet rundt', 30, 10, 60),
      control('w', 'S-ens bredde', 176, 140, 230),
    ],
    draw({ t, r, p, w }) {
      const h = 236
      const m = w / 2
      const outer = r ? r + t / 2 : 0
      const inner = Math.max(0, r - t / 2)
      const a = (h - t) / 2
      const b = (h + t) / 2
      return [
        polygon([[m, 0], [0, 0], [0, b], [m, b], [m, a], [t, a], [t, t], [m, t]], [0, outer, outer, 0, 0, inner, inner, 0]),
        rect(0, h - t, m, h),
        polygon(
          [
            [m, -p], [w + p, -p], [w + p, h + p], [m, h + p], [m, h], [w, h],
            [w, a], [m, a], [m, t], [w, t], [w, 0], [m, 0],
          ],
          [0, 0, 0, 0, 0, outer, outer, 0, 0, 0, 0, 0],
        ),
        polygon([[m, b], [w - t, b], [w - t, h - t], [m, h - t]], [0, inner, inner, 0]),
      ]
    },
  },
  {
    id: 'C05',
    name: 'Tekstlinjene',
    idea: 'En side med tekstlinjer der S-en er det som ikke er skrevet. Omrisset finnes bare i linjenes ender.',
    strengths: 'Gjør en vanlig tekstflate til et merke. Trer sterkere fram jo lenger unna man ser den.',
    weaknesses: 'Mange små deler, så den trenger en versjon med færre linjer under 32 px. Stripene gir et snev av 1980-talls dataselskap.',
    controls: [
      control('n', 'Antall linjer', 11, 7, 15, 2),
      control('k', 'Linjenes tykkelse', 0.7, 0.4, 0.88, 0.02),
      control('t', 'S-ens tykkelse', 48, 30, 60),
      control('b', 'Linjestubber i S-en', 0, 0, 0.3, 0.02),
    ],
    draw({ n, k, t, b }) {
      const w = 216
      const h = 240
      const step = h / n
      // S-en står nøyaktig én linje inn fra topp og bunn.
      const letter = { x0: 24, x1: w - 24, y0: step, y1: h - step, t }
      return Array.from({ length: n }, (_, i) => {
        const y = (i + 0.5) * step
        const thick = (step * k) / 2
        const span = sSpan(y, letter)
        if (!span) return [rect(0, y - thick, w, y + thick)]
        const [from, to] = span
        const thin = (step * b) / 2
        return [
          rect(0, y - thick, from, y + thick),
          rect(to, y - thick, w, y + thick),
          ...(thin > 0.4 ? [rect(from, y - thin, to, y + thin)] : []),
        ]
      }).flat()
    },
  },
  {
    id: 'C06',
    name: 'Skyggen',
    idea: 'Bare skyggen er tegnet. Bokstaven som kaster den, finnes ikke, men alle ser den.',
    strengths: 'Lett, luftig og overraskende. Et tydelig eksempel på at Slaids handler om det som ikke fylles.',
    weaknesses: 'Skyggeskrift er en gammel sjanger. Tynne deler gjør den svakest av alle i 16 px.',
    controls: [
      control('d', 'Skyggens lengde', 22, 8, 36),
      control('w', 'S-ens bredde', 160, 130, 220),
      control('u', 'S-ens tykkelse', 40, 36, 52),
    ],
    draw({ d, w, u }) {
      return [
        polygon([[w, 0], [w + d, d], [w + d, u + d], [u + d, u + d], [u + d, 2 * u], [u, 2 * u], [u, u], [w, u]]),
        polygon([[0, 3 * u], [w - u, 3 * u], [w - u, 3 * u + d], [d, 3 * u + d]]),
        polygon([[w, 2 * u], [w + d, 2 * u + d], [w + d, 5 * u + d], [d, 5 * u + d], [0, 5 * u], [w, 5 * u]]),
      ]
    },
  },
  {
    id: 'C07',
    name: 'Rundt hjørnet',
    idea: 'To soner brettes rundt et hjørne, og mellomrommet mellom dem følger med rundt som en S. Flatt eller rom? Begge deler stemmer.',
    strengths: 'Forener soner, negativt rom og perspektiv i to flater. Svært markant silhuett.',
    weaknesses: 'Skjoldformen kan gi assosiasjoner til sport, spill eller sikkerhet.',
    controls: [
      control('k', 'Brettets vinkel', 15, 0, 30, 1, '°'),
      gap(23, 10, 40),
      control('x', 'S-ens bredde', 58, 36, 80),
      control('y', 'S-ens høyde', 62, 40, 80),
    ],
    draw({ k, g, x, y }) {
      const w = 208
      const h = 224
      const zone = interlocked(w, h, g, x, y)
      const slope = Math.tan((k * Math.PI) / 180)
      const fold = (points) => points.map(([px, py]) => [px, py - slope * Math.abs(px - w / 2)])
      return [polygon(fold(zone)), polygon(fold(halfTurn(zone, [w / 2, h / 2])))]
    },
  },
]
