import { place } from '../geometry/measure.mjs'
import { band, halfTurn, polygon, rect, sLine, sector, slit } from '../geometry/shapes.mjs'
import { control, gap } from './controls.mjs'
import { blocks, halfDiscs, monoline, setWord, spell, wordWidth } from './letters.mjs'

/*
 * Typografiske retninger har to tegninger: `wordmark` er selve logoen, og
 * `draw` er det kompakte symbolet som hører til.
 */
export default [
  {
    id: 'E01',
    name: 'Rund mot rett',
    idea: 'Én regel for alle bokstavene: det som vender mot stammen er rett, det som vender ut er rundt. Symbolet er en a-form med s-en stanset ut.',
    strengths: 'Lettlest og vennlig, men med presis konstruksjon. Fungerer i lange linjer og små størrelser.',
    weaknesses: 'Nær geometriske skrifttyper som allerede finnes. Særpreget sitter i detaljer som må pusses videre.',
    controls: [
      control('w', 'Strektykkelse', 23, 10, 30),
      control('r', 'Avrunding', 36, 0, 42),
      control('m', 'Bokstavavstand', 19, 8, 40),
    ],
    wordmark: ({ w, r, m }) => setWord(spell(monoline({ weight: w, radius: r }), 'slaids'), m),
    draw({ w, r }) {
      const t = w * 1.15
      const side = 210
      const line = sLine(66, 47, side - 66, side - 47, { start: side - 54, end: 54 })
      return [rect(0, 0, side, side, [r * 2.4, 0, 0, r * 2.4]) + slit(line, t, Math.min(r, 29))]
    },
  },
  {
    id: 'E02',
    name: 'Hugget i blokk',
    idea: 'Seks hele flater på rad. Bokstavene oppstår når hver flate får noen få snitt, og snittene er like brede som avstanden mellom bokstavene.',
    strengths: 'Ordet er bygget slik en slide er bygget. Stor tyngde på skilt, forsider og klær.',
    weaknesses: 'Høyrøstet. Snittene lukker seg i små størrelser, og L-en skiller seg ut fordi den må ha luft.',
    controls: [gap(9, 4, 16), control('h', 'Høyde', 120, 84, 190), control('w', 'Bokstavbredde', 84, 64, 120)],
    wordmark({ g, h, w }) {
      const b = blocks(g)
      return setWord([b.S(w, h), b.L(w * 0.74, h), b.A(w * 1.04, h), b.I(w * 0.42, h), b.D(w, h), b.S(w, h)], g)
    },
    draw({ g, h, w }) {
      const scale = 190 / h
      return blocks(g * scale).S(w * scale * 1.12, 190).paths
    },
  },
  {
    id: 'E03',
    name: 'Halvsirkler og stammer',
    idea: 'Hele ordet av to former: halvsirkelen og stammen. Hulrommene i a og d er fjernet, og et fast mellomrom gjør jobben.',
    strengths: 'Svært gjenkjennelig ordbilde med rytme som et mønster. S-en av to halvsirkler er et sterkt symbol alene.',
    weaknesses: 'Bokstaven a kan leses som en d uten hals, så ordet må læres. Slektskap med sjablongskrift fra 1920-tallet.',
    controls: [
      control('w', 'Stammens bredde', 28, 14, 44),
      gap(8, 3, 18),
      control('t', 'S-ens armer', 10, 0, 34),
      control('m', 'Bokstavavstand', 13, 4, 30),
    ],
    wordmark: ({ w, g, t, m }) => setWord(spell(halfDiscs({ stem: w, g, tail: t }), 'slaids'), m),
    draw({ g }) {
      const r = 60
      const e = (g * 1.6) / 2
      return [sector(-e, -r, r, 0, 90, 270), sector(e, r, r, 0, -90, 90)]
    },
  },
  {
    id: 'E04',
    name: 'Rammen',
    idea: 'Første og siste s strekker hver sin arm rundt resten av ordet og danner en ramme. Mellom dem står «laid», altså lagt på plass.',
    strengths: 'Utnytter at navnet begynner og slutter likt. Ordet blir selv en slide med innhold.',
    weaknesses: 'De små bokstavene er under halvparten av høyden, så ordmerket trenger god plass. Kan gi et retro-preg.',
    controls: [
      control('w', 'Rammens tykkelse', 22, 10, 30),
      control('g', 'Luft rundt «laid»', 22, 12, 34),
      control('h', 'Høyde', 200, 170, 260),
      control('m', 'Bokstavavstand', 17, 8, 30),
    ],
    wordmark({ w, g, h, m }) {
      const arm = 92
      const e = w / 2
      const ascender = h - 2 * (w + g)
      const x = ascender * 0.67
      const inner = spell(monoline({ x, ascender, weight: w * 0.92, bowl: x * 0.88, radius: x * 0.3 }), 'laid')
      const width = 2 * (arm + g) + wordWidth(inner, m)
      const first = sLine(e, e, arm - e, h - e, { start: width - arm, end: 0 })
      const turn = (h - w) / 4
      return [
        band(first, w, turn),
        ...setWord(inner, m).map((d) => place(d, { dx: arm + g, dy: h - w - g })),
        band(halfTurn(first, [width / 2, h / 2]), w, turn),
      ]
    },
    draw({ w, g }) {
      const t = w * 1.25
      const e = t / 2
      const h = 200
      const width = 268
      const arm = 100
      return [
        band(sLine(e, e, arm - e, h - e, { start: width, end: 0 }), t, (h - t) / 4),
        rect(arm + g * 0.9, t + g * 0.9, width, h),
      ]
    },
  },
  {
    id: 'E05',
    name: 'Plakaten',
    idea: 'Bokstavene er sonene. Seks tegn fyller et kvadrat, og hvert av dem strekkes til det passer i sin egen rute.',
    strengths: 'Viser hva Slaids gjør, med Slaids’ eget navn. Kraftig på forsider, plakater og profilbilder.',
    weaknesses: 'Må leses i tre linjer, og passer ikke i en smal toppmeny. Under 48 px må symbolet brukes: S-en over to tomme soner.',
    controls: [
      gap(11, 5, 18),
      control('a', 'Første linje, S mot L', 0.63, 0.45, 0.75, 0.01),
      control('b', 'Midtlinjens I', 0.16, 0.08, 0.3, 0.01),
      control('h', 'Siste linjes høyde', 0.34, 0.24, 0.46, 0.01),
    ],
    wordmark({ g, a, b, h }) {
      const side = 240
      const block = blocks(g)
      const last = side * h
      const row = (side - last - 2 * g) / 2
      const wide = side * a
      const narrow = side * b
      const letters = (side - narrow - 2 * g) / 2
      const at = ({ paths }, dx, dy) => paths.map((d) => place(d, { dx, dy }))
      return [
        ...at(block.S(wide, row), 0, row),
        ...at(block.L(side - wide - g, row), wide + g, row),
        ...at(block.A(letters, row), 0, 2 * row + g),
        ...at(block.I(narrow, row), letters + g, 2 * row + g),
        ...at(block.D(letters, row), side - letters, 2 * row + g),
        ...at(block.S(side, last), 0, side),
      ]
    },
    draw({ g }) {
      const e = g * 1.5
      const top = 142
      const side = 240
      const cut = ((side - e) * 2) / 3
      return [
        ...blocks(e).S(side, top).paths.map((d) => place(d, { dy: top })),
        rect(0, top + e, cut, side),
        rect(cut + e, top + e, side, side),
      ]
    },
  },
  {
    id: 'E06',
    name: 'Vektskalaen',
    idea: 'Ordet går fra tungt til lett i faste trinn, slik en presentasjon går fra overskrift til detalj. Symbolet gjør det samme fra topp til bunn.',
    strengths: 'Bevegelse og hierarki i et ellers rolig ord. Kan utvides til et helt typografisk system.',
    weaknesses: 'Den siste s-en er tynn og kan forsvinne på dårlig trykk. Ujevn vekt er vanskelig ved siden av annen tekst.',
    controls: [
      control('f', 'Første bokstav', 29, 14, 32),
      control('l', 'Siste bokstav', 7, 4, 28),
      control('m', 'Bokstavavstand', 17, 8, 34),
    ],
    wordmark({ f, l, m }) {
      const letters = [...'slaids'].map((character, i) => monoline({ weight: f + ((l - f) * i) / 5, bowl: 84, radius: 34 })[character])
      return setWord(letters, m)
    },
    draw({ f, l }) {
      // Tre vannrette streker, tung, middels og lett, og svinger som binder dem sammen.
      const w = 176
      const [a, b, c] = [f, (f + l) / 2, l].map((weight) => weight * 1.9)
      const space = 46
      const y1 = a + space
      const y2 = y1 + b + space
      const left = (a + b) / 2
      const right = (b + c) / 2
      const upper = y1 + b
      const lower = y2 + c - y1
      return [
        polygon(
          [
            [0, 0], [w, 0], [w, a], [left, a], [left, y1], [w, y1],
            [w, y2 + c], [0, y2 + c], [0, y2], [w - right, y2], [w - right, upper], [0, upper],
          ],
          [upper / 2, 0, 0, space / 2, space / 2, lower / 2, lower / 2, 0, 0, space / 2, space / 2, upper / 2],
        ),
      ]
    },
  },
]
