import { circle, circleInRect, polygon, rect } from '../geometry/shapes.mjs'
import { control, gap } from './controls.mjs'

const SIDE = 240

export default [
  {
    id: 'A01',
    name: 'Innerste sone',
    idea: 'Et kvadrat deles 2 : 3 om og om igjen, og hver deling går inn i det som er igjen. Regelen stopper i én sirkel: stedet blikket skal lande.',
    strengths: 'Viser Slaids’ rekursive layout uten forklaring. Sirkelen gir et klart fokuspunkt.',
    weaknesses: 'Fem flater er mye i 16 px, og rutenett av rektangler er et vanlig motiv blant designverktøy.',
    controls: [gap(14, 4, 30), control('q', 'Andel per deling', 0.4, 0.25, 0.55, 0.01), control('r', 'Hjørneradius', 0, 0, 30)],
    draw({ g, q, r }) {
      const a = (SIDE - g) * q
      const b = (SIDE - a - 2 * g) * q
      const c = SIDE - a - b - 2 * g
      const x = a + g
      return [
        rect(0, 0, a, SIDE, r),
        rect(x, 0, SIDE, a, r),
        rect(SIDE - b, x, SIDE, SIDE, r),
        rect(x, SIDE - b, x + c, SIDE, r),
        circle(x + c / 2, x + c / 2, c / 2),
      ]
    },
  },
  {
    id: 'A02',
    name: 'Forskjøvet vindmølle',
    idea: 'Fire ulike soner legger seg rundt et tomt midtfelt. Mellomrommet er det samme overalt, selv om ingen av sonene er like.',
    strengths: 'Tydelig bevegelse rundt en rolig midte. Asymmetrien gjør et kjent mønster til noe eget.',
    weaknesses: 'Vindmøllemønsteret finnes i parkett og tekstil, så særpreget ligger bare i proporsjonene.',
    controls: [
      gap(16, 4, 32),
      control('x', 'Midtfelt vannrett', 96, 50, 140),
      control('y', 'Midtfelt loddrett', 120, 50, 140),
      control('s', 'Midtfeltets størrelse', 52, 24, 80),
      control('r', 'Hjørneradius', 0, 0, 24),
    ],
    draw({ g, x, y, s, r }) {
      return [
        rect(0, 0, x + s, y - g, r),
        rect(x + s + g, 0, SIDE, y + s, r),
        rect(x, y + s + g, SIDE, SIDE, r),
        rect(0, y, x - g, SIDE, r),
      ]
    },
  },
  {
    id: 'A03',
    name: 'Nøstet hjørne',
    idea: 'Hver sone rommer den neste. Rammene er 3, 2 og 1 enheter tykke, og alle deler det samme hjørnet.',
    strengths: 'Hierarki i ett blikk, med sterk rytme og dybde uten perspektiv.',
    weaknesses: 'Kan minne om signalstyrke eller trapper. Den innerste vinkelen blir smal i små størrelser.',
    controls: [gap(14, 4, 24), control('u', 'Tykkelse, innerste ramme', 26, 14, 32), control('r', 'Ytre hjørne', 0, 0, 120)],
    draw({ g, u, r }) {
      const frames = []
      let edge = 0
      for (const width of [3 * u, 2 * u, u]) {
        const inner = edge + width
        frames.push(
          polygon(
            [[edge, edge], [SIDE, edge], [SIDE, inner], [inner, inner], [inner, SIDE], [edge, SIDE]],
            [Math.max(0, r - edge), 0, 0, Math.max(0, r - inner), 0, 0],
          ),
        )
        edge = inner + g
      }
      return [...frames, rect(edge, edge, SIDE, SIDE, [Math.max(0, r - edge), 0, 0, 0])]
    },
  },
  {
    id: 'A04',
    name: 'Rund slide',
    idea: 'Den vanligste sliden i Slaids, en tittel over to kolonner i forholdet 2 : 1, stanset ut som en sirkel i stedet for en skjerm.',
    strengths: 'Sirkelen skiller seg fra alle de firkantede konkurrentene. Bare tre flater, så den tåler å bli liten.',
    weaknesses: 'Kan ved første øyekast leses som et kakediagram eller bokstaven T.',
    controls: [
      gap(15, 4, 34),
      control('t', 'Tittelens høyde', 0.32, 0.2, 0.5, 0.01),
      control('c', 'Kolonnedeling', 0.66, 0.35, 0.8, 0.01),
    ],
    draw({ g, t, c }) {
      const top = SIDE * t
      const column = SIDE * c
      return [
        [0, 0, SIDE, top - g / 2],
        [0, top + g / 2, column - g / 2, SIDE],
        [column + g / 2, top + g / 2, SIDE, SIDE],
      ].map((zone) => circleInRect(SIDE / 2, SIDE / 2, SIDE / 2, ...zone))
    },
  },
  {
    id: 'A05',
    name: 'Storhjørnet',
    idea: 'Tre soner i 2 : 1, der ett hjørne får svinge fritt og hjørnet på skrå overfor svarer i halv størrelse. Struktur og frihet i samme form.',
    strengths: 'Egen silhuett som kjennes igjen også når mellomrommene er borte. Rolig og selvsikker.',
    weaknesses: 'Uten forklaring kan formen leses som et blad eller en hjelm.',
    controls: [
      gap(14, 4, 34),
      control('q', 'Forhold', 0.667, 0.5, 0.8, 0.01),
      control('r', 'Det store hjørnet', 150, 0, 160),
      control('k', 'Det lille hjørnet', 75, 0, 80),
    ],
    draw({ g, q, r, k }) {
      const a = (SIDE - g) * q
      return [
        rect(0, 0, SIDE, a, [r, 0, 0, 0]),
        rect(0, a + g, a, SIDE),
        rect(a + g, a + g, SIDE, SIDE, [0, 0, k, 0]),
      ]
    },
  },
  {
    id: 'A06',
    name: 'Fordobling',
    idea: 'Tre kvadrater langs diagonalen, hvert dobbelt så stort som det forrige. To rolige soner fyller resten av flaten.',
    strengths: 'Matematikken er synlig, og diagonalen gir vekst og retning i et ellers strengt kvadrat.',
    weaknesses: 'Det minste kvadratet er bare to piksler i 16 px. Kan minne om et pikselmønster.',
    controls: [gap(14, 4, 30), control('q', 'Vekst per steg', 2, 1.4, 2.6, 0.05, '×'), control('r', 'Hjørneradius', 0, 0, 24)],
    draw({ g, q, r }) {
      const unit = SIDE / (1 + q + q * q)
      const second = unit * (1 + q)
      return [
        rect(0, 0, unit, unit, r),
        rect(unit, unit, second, second, r),
        rect(second, second, SIDE, SIDE, r),
        rect(second + g, 0, SIDE, second - g, r),
        rect(0, second + g, second - g, SIDE, r),
      ]
    },
  },
]
