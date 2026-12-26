import { band, path, polygon, rect, sLine, strip } from '../geometry/shapes.mjs'
import { control, gap } from './controls.mjs'

export default [
  {
    id: 'B01',
    name: 'To snitt',
    idea: 'En massiv flate blir til en S med bare to snitt. Snittene er like brede og går like langt inn, ett fra hver side.',
    strengths: 'Så enkel at den kan tegnes etter hukommelsen. Holder form helt ned i 16 px.',
    weaknesses: 'En kraftig S er i seg selv vanlig, så eierskapet må ligge i de smale snittene og de store svingene.',
    controls: [
      control('s', 'Snittbredde', 20, 8, 40),
      control('k', 'Snittdybde', 0.7, 0.4, 0.85, 0.01),
      control('r', 'Store svinger', 84, 0, 90),
      control('w', 'Bredde', 208, 150, 250),
    ],
    draw({ s, k, r, w }) {
      const h = 232
      const t = (h - 2 * s) * 0.305
      const inner = w * (1 - k)
      const e = s / 2
      return [
        polygon(
          [
            [0, 0], [w, 0], [w, t], [inner, t], [inner, t + s], [w, t + s],
            [w, h], [0, h], [0, h - t], [w - inner, h - t], [w - inner, h - t - s], [0, h - t - s],
          ],
          [r, 0, 0, e, e, r, r, 0, 0, e, e, r],
        ),
      ]
    },
  },
  {
    id: 'B02',
    name: 'Proporsjonalt spor',
    idea: 'Tre spor med tykkelse 1 : 2 : 3 følger hverandre gjennom S-en. Det tykke ligger innerst i den ene svingen og ytterst i den andre, så rytmen snur på veien.',
    strengths: 'Forholdstall og fast mellomrom blir til bevegelse. Rik i stor størrelse og godt utgangspunkt for mønster og animasjon.',
    weaknesses: 'Det tynneste sporet forsvinner under 24 px og krever en enklere småversjon. Stripet S har et drag av 1970-tallet.',
    controls: [
      gap(10, 4, 18),
      control('u', 'Tynneste spor', 11, 6, 16),
      control('r', 'Svingradius', 52, 30, 52),
      control('w', 'Bredde', 150, 110, 210),
    ],
    draw({ g, u, r, w }) {
      const line = sLine(0, 0, w, 208)
      const lanes = []
      let edge = -(6 * u + 2 * g) / 2
      for (const width of [u, 2 * u, 3 * u]) {
        lanes.push(strip(line, edge, edge + width, r))
        edge += width + g
      }
      return lanes
    },
  },
  {
    id: 'B03',
    name: 'Fire sirkler',
    idea: 'En klassisk S med tykt og tynt, tegnet med fire sirkelbuer. Kontrasten oppstår fordi de indre sirklene ikke ligger midt i de ytre.',
    strengths: 'Eleganse fra trykkekunsten med geometri fra Slaids. Skiller seg klart ut blant tunge app-ikoner.',
    weaknesses: 'De tynne partiene er sårbare i 16 px. Uttrykket kan oppfattes som mote eller forlag mer enn programvare.',
    controls: [
      control('m', 'Tykkelse på midten', 54, 30, 70),
      control('n', 'Tykkelse i toppen', 9, 3, 24),
      control('c', 'Åpning', -0.34, -0.6, 0, 0.02),
    ],
    draw({ m, n, c }) {
      const outer = 68
      const half = m / 2
      const inner = outer - (n + m) / 2
      const outerY = half - outer
      const innerY = -half - inner
      const y = Math.max(innerY - inner * 0.9, Math.min(innerY + inner * 0.9, outerY + outer * c))
      const outerX = Math.sqrt(outer ** 2 - (y - outerY) ** 2)
      const innerX = Math.sqrt(inner ** 2 - (y - innerY) ** 2)
      return [
        path([outerX, y])
          .arc(outer, 0, half, 0, 1)
          .arc(inner, -innerX, -y, 1, 1)
          .line(-outerX, -y)
          .arc(outer, 0, -half, 0, 1)
          .arc(inner, innerX, y, 1, 1)
          .close(),
      ]
    },
  },
  {
    id: 'B04',
    name: 'Fem like flater',
    idea: 'Fem helt like flater. Ingen av dem er en bokstav, men når hver av dem skyves litt til siden, står det en S.',
    strengths: 'Navnet ligger i handlingen: slides som glir. Lett å animere og umiddelbart modulær.',
    weaknesses: 'S-en er antydet og kan overses. Kan leses som en skjev bunke eller tekstlinjer.',
    controls: [
      control('a', 'Forskyvning', 32, 0, 60),
      gap(10, 2, 24),
      control('h', 'Flatens høyde', 36, 20, 50),
      control('w', 'Flatens bredde', 140, 90, 200),
      control('r', 'Runde ender', 0, 0, 25),
    ],
    draw({ a, g, h, w, r }) {
      return [0.62, -1, 0, 1, -0.62].map((side, i) => {
        const x = side * a
        const y = i * (h + g)
        return rect(x, y, x + w, y + h, r)
      })
    },
  },
  {
    id: 'B05',
    name: 'Seks moduler',
    idea: 'Seks like store ruter i to kolonner. Fire av dem har ett hjørne rundet helt ut, og bare det gjør rutenettet til en S.',
    strengths: 'Ett byggesett, to brikker, tydelig bokstav. Modulene kan gjenbrukes som mønster, ikoner og sidelayout.',
    weaknesses: 'Kvartsirkler i rutenett er populært i moderne identiteter, så nærliggende merker bør undersøkes før valg.',
    controls: [gap(10, 2, 26), control('k', 'Avrunding', 1, 0, 1, 0.02), control('p', 'Modulens høyde', 1, 0.75, 1.3, 0.01)],
    draw({ g, k, p }) {
      const w = 78
      const h = w * p
      const r = Math.min(w, h) * k
      return [
        [0, 0, [r, 0, 0, 0]],
        [1, 0, 0],
        [0, 1, [0, 0, 0, r]],
        [1, 1, [0, r, 0, 0]],
        [0, 2, 0],
        [1, 2, [0, 0, r, 0]],
      ].map(([column, row, radius]) => {
        const x = column * (w + g)
        const y = row * (h + g)
        return rect(x, y, x + w, y + h, radius)
      })
    },
  },
  {
    id: 'B06',
    name: 'Meander',
    idea: 'S-en bøyer endene inn i seg selv og lager en sone i hver munning. Samme regel én gang til, som i sonetreet.',
    strengths: 'Rekursjon og bokstav i én linje. Eldgammelt ornament gjort til et presist, moderne tegn.',
    weaknesses: 'Tett i små størrelser, og kan minne om en gresk mønsterkant eller en labyrint.',
    controls: [
      control('w', 'Linjetykkelse', 28, 14, 38),
      control('k', 'Innoverbøyde ender', 0.63, 0.25, 0.72, 0.01),
      control('r', 'Hjørneradius', 0, 0, 26),
    ],
    draw({ w, k, r }) {
      const u = 26
      const reach = 8 * (1 - k)
      const line = [[reach, 2], [8, 2], [8, 0], [0, 0], [0, 4], [8, 4], [8, 8], [0, 8], [0, 6], [8 - reach, 6]]
      return [band(line.map(([x, y]) => [x * u, y * u]), w, r)]
    },
  },
]
