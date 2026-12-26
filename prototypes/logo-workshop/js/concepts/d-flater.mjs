import { clipAbove, polygon, rect, rotate, sector } from '../geometry/shapes.mjs'
import { control, gap } from './controls.mjs'

export default [
  {
    id: 'D01',
    name: 'Skyvet',
    idea: 'En ring er delt i to, og halvdelene er på vei forbi hverandre. O-en blir en S i det øyeblikket noen skyver, altså «slides».',
    strengths: 'Navnet, bevegelsen og bokstaven er samme handling. Kan animeres fra hel ring til S.',
    weaknesses: 'To buede kroker kan minne om en lenke eller om lyd- og musikktjenester. Trenger en grundig likhetssjekk.',
    controls: [
      control('s', 'Hvor langt den er skjøvet', 0.7, 0, 1, 0.01),
      control('t', 'Tykkelse', 46, 20, 72),
      gap(14, 0, 34),
    ],
    draw({ s, t, g }) {
      const r = 100
      const slide = (s * (r - t / 2)) / 2
      return [sector(-g / 2, -slide, r, r - t, 90, 270), sector(g / 2, slide, r, r - t, -90, 90)]
    },
  },
  {
    id: 'D02',
    name: 'To lysbilder',
    idea: 'To like flater i 16 : 9. Den ene er skjøvet til siden, og begge er rundet i hver sin ende. Mer skal det ikke til for å skrive S.',
    strengths: 'Minst mulig form for størst mulig gjenkjennelse. Svært sterk i små størrelser og lett å brodere, stanse og gravere.',
    weaknesses: 'Så enkel at noen andre kan ha tegnet noe lignende. Må sjekkes mot varemerkeregistre.',
    controls: [
      control('o', 'Forskyvning', 0.3, 0, 0.6, 0.01),
      gap(12, 0, 34),
      control('r', 'Avrunding', 0.5, 0, 0.5, 0.01),
      control('p', 'Flatens høyde', 99, 60, 120),
    ],
    draw({ o, g, r, p }) {
      const w = 176
      const x = w * o
      const round = p * r
      return [
        rect(x, 0, x + w, p, [round, 0, 0, round]),
        rect(0, p + g, w, 2 * p + g, [0, round, round, 0]),
      ]
    },
  },
  {
    id: 'D03',
    name: 'Viften',
    idea: 'Én slide ligger foran, resten av presentasjonen folder seg ut bak den. Alle dreier om samme punkt med like store vinkler.',
    strengths: 'Rekkefølge og fremdrift uten piler. Dynamisk silhuett som ingen firkantet stabel har.',
    weaknesses: 'Kan leses som spillkort eller fargevifte. De bakerste kilene blir tynne i 16 px.',
    controls: [
      control('n', 'Antall slides', 4, 2, 6),
      control('a', 'Vinkel mellom slidene', 20, 10, 32, 1, '°'),
      gap(9, 3, 20),
      control('p', 'Bredde mot høyde', 1.6, 1.2, 1.9, 0.01),
    ],
    draw({ n, a, g, p }) {
      const h = 118
      const front = [[0, -h], [h * p, -h], [h * p, 0], [0, 0]]
      const behind = Array.from({ length: n - 1 }, (_, i) => {
        const edge = rotate([[0, -h - g], [h * p, -h - g]], -i * a)
        return polygon(clipAbove(rotate(front, -(i + 1) * a), edge))
      })
      return [polygon(front), ...behind]
    },
  },
  {
    id: 'D04',
    name: 'Virvelen',
    idea: 'En flate inni en flate inni en flate, hver dreid like mye og krympet akkurat nok til å berøre kanten av den forrige.',
    strengths: 'Hypnotisk, matematisk eksakt og full av bevegelse, selv om alt er rette linjer.',
    weaknesses: 'Kan minne om en kamerablender eller op-art fra 1960-tallet. Spissene fylles igjen under 20 px.',
    controls: [control('n', 'Antall lag', 5, 3, 9, 2), control('a', 'Dreining per lag', 15, 5, 40, 1, '°')],
    draw({ n, a }) {
      const angle = (a * Math.PI) / 180
      let half = 120
      const layers = Array.from({ length: n }, (_, i) => {
        const square = rotate([[-half, -half], [half, -half], [half, half], [-half, half]], i * a)
        half /= Math.cos(angle) + Math.sin(angle)
        // Annethvert lag tegnes motsatt vei og blir hull i laget utenfor.
        return polygon(i % 2 ? square.reverse() : square)
      })
      const pieces = []
      for (let i = 0; i < layers.length; i += 2) pieces.push(layers[i] + (layers[i + 1] ?? ''))
      return pieces
    },
  },
  {
    id: 'D05',
    name: 'Rommet',
    idea: 'Tre soner på en flat side, eller to vegger og et gulv? Én skrå linje gjør layouten til et rom du kan gå inn i.',
    strengths: 'Enkel tvetydighet som belønner et blikk til. Knytter presentasjonen til scenen den holdes på.',
    weaknesses: 'Mangler bokstav og må læres sammen med navnet. Kan leses som arkitektur eller interiør.',
    controls: [
      gap(14, 4, 30),
      control('x', 'Hjørnets plass, vannrett', 0.38, 0.2, 0.7, 0.01),
      control('y', 'Hjørnets plass, loddrett', 0.62, 0.35, 0.8, 0.01),
      control('h', 'Høyde', 200, 150, 240),
    ],
    draw({ g, x, y, h }) {
      const w = 240
      const e = g / 2
      const cx = w * x
      const cy = h * y
      const slope = (h - cy) / cx
      // Skrålinjens to kanter ligger like langt fra hverandre som de andre mellomrommene.
      const shift = e * Math.hypot(1, slope)
      const edgeY = (px, side) => cy + (cx - px) * slope + side * shift
      const edgeX = (py, side) => cx - (py - cy - side * shift) / slope
      return [
        polygon([[0, 0], [cx - e, 0], [cx - e, edgeY(cx - e, -1)], [0, edgeY(0, -1)]]),
        rect(cx + e, 0, w, cy - e),
        polygon([[edgeX(cy + e, 1), cy + e], [w, cy + e], [w, h], [edgeX(h, 1), h]]),
      ]
    },
  },
  {
    id: 'D06',
    name: 'Brettet flate',
    idea: 'Én slide brettet to ganger og sett på skrå ovenfra. Tre like brede flater, tre retninger, én S.',
    strengths: 'S-en kommer av brettingen og ikke av tegning. Sterk diagonal og dybde med helt flate former.',
    weaknesses: 'Isometriske bånd er brukt av flere teknologiselskaper, og Sublime Text har en brettet S. Kan også ses som en trapp eller en stol.',
    controls: [
      gap(10, 0, 26),
      control('l', 'Flatens lengde', 120, 70, 170),
      control('w', 'Flatens dybde', 80, 50, 120),
      control('h', 'Høyde på brettet', 84, 50, 120),
    ],
    draw({ g, l, w, h }) {
      const cos = Math.cos(Math.PI / 6)
      const at = (a, b, up) => [(a - b) * cos, (a + b) / 2 - up]
      const face = (...corners) => polygon(corners.map(([a, b, up]) => at(a, b, up)))
      return [
        face([0, 0, h], [l, 0, h], [l, w - g, h], [0, w - g, h]),
        face([0, w, h], [l, w, h], [l, w, g], [0, w, g]),
        face([0, w, 0], [l, w, 0], [l, 2 * w, 0], [0, 2 * w, 0]),
      ]
    },
  },
]
