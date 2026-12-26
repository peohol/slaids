import { band, circle, halfTurn, hole, path, polygon, rect, rotate } from '../geometry/shapes.mjs'
import { control, gap } from './controls.mjs'

export default [
  {
    id: 'F01',
    name: 'Seksjonstegnet',
    idea: 'Paragraftegnet er to s-er lagt i hverandre, og betyr «seksjon». Slaids begynner og slutter på s, og er bygget av soner. Tegnet var allerede ledig.',
    strengths: 'Historisk forankret, lett å skrive for hånd og finnes på tastaturet. Midtfeltet er en sone.',
    weaknesses: 'I Norge betyr § først og fremst lov og jus. Det må snus av konteksten og kan være for sterkt.',
    controls: [
      control('w', 'Strektykkelse', 28, 14, 38),
      control('a', 'Løkkenes høyde', 58, 46, 76),
      control('b', 'Bredde', 112, 80, 160),
      control('r', 'Avrunding', 1, 0, 1, 0.02),
    ],
    draw({ w, a, b, r }) {
      const e = w / 2
      const turn = (a / 2) * r
      const outer = turn ? turn + e : 0
      const hook = [[b * 0.94, 0], [0, 0], [0, a], [b / 2, a]]
      return [
        [
          rect(-e, a - e, b + e, 2 * a + e, outer) + hole(e, a + e, b - e, 2 * a - e, Math.max(0, turn - e)),
          band(hook, w, turn),
          band(halfTurn(hook, [b / 2, 1.5 * a]), w, turn),
        ].join(''),
      ]
    },
  },
  {
    id: 'F02',
    name: 'Seilet',
    idea: 'Et lerret er både det man viser bilder på og det man seiler med. To kvartsirkler og et skrog, med samme mellomrom overalt.',
    strengths: 'Varmt og fortellende der kategorien ellers er abstrakt. Gjenkjennelig på et øyeblikk, også for barn.',
    weaknesses: 'Seilbåter er mye brukt i logoer, særlig langs kysten. Koblingen til lerretet må fortelles.',
    controls: [
      gap(13, 4, 26),
      control('r', 'Storseilet', 150, 110, 180),
      control('j', 'Forseilet', 0.52, 0.25, 0.8, 0.01),
      control('h', 'Skrogets dybde', 48, 24, 80),
    ],
    draw({ g, r, j, h }) {
      const front = r * j
      const top = r * 0.36
      const bow = -g - front - 8
      const stern = r + 8
      const chord = stern - bow
      const hull = (chord * chord) / 4 / (2 * h) + h / 2
      return [
        path([0, 0]).arc(r, r, r, 1).line(0, r).close(),
        path([-g, top]).line(-g, r).line(-g - front, r).arc(r, -g, top, 0).close(),
        path([bow, r + g]).line(stern, r + g).arc(hull, bow, r + g, 1).close(),
      ]
    },
  },
  {
    id: 'F03',
    name: 'Uroen',
    idea: 'En uro er et hierarki i balanse: hver arm bærer to deler, og én av dem kan være en ny arm. Akkurat som sonetreet i Slaids.',
    strengths: 'Lekent og poetisk, men strukturelt helt riktig. Kan bevege seg svakt når den animeres.',
    weaknesses: 'Tynne armer og seks deler krever plass. I små størrelser kan den leses som et organisasjonskart.',
    controls: [
      control('w', 'Armenes tykkelse', 14, 8, 22),
      control('s', 'Delenes størrelse', 1, 0.7, 1.15, 0.01),
      control('x', 'Opphenget', 112, 80, 134),
    ],
    draw({ w, s, x }) {
      const e = w / 2
      const string = (at, y0, y1) => rect(at - e, y0, at + e, y1)
      const arm = (x0, x1, y) => rect(x0 - e, y - e, x1 + e, y + e)
      const joint = Math.max(x + 40, 140)
      return [
        [string(x, 0, 30), arm(46, 190, 30), string(46, 30, 82), rect(46 - 46 * s, 78, 46 + 46 * s, 78 + 92 * s)].join(''),
        [
          string(190, 30, 86), arm(joint, 228, 86),
          string(joint, 86, 126), circle(joint, 120 + 33 * s, 33 * s),
          string(228, 86, 154), rect(228 - 25 * s, 150, 228 + 25 * s, 150 + 78 * s),
        ].join(''),
      ]
    },
  },
  {
    id: 'F04',
    name: 'Delingstegnet',
    idea: 'Slaids deler flater. Her deler delingstegnet seg selv: streken er en slide som er delt 1 : 2.',
    strengths: 'Et tegn alle kan, brukt på en ny måte. Forteller nøyaktig hva produktet gjør.',
    weaknesses: 'Kan leses som kalkulator eller matematikkfag, og ÷ har ingen kobling til navnet.',
    controls: [
      gap(16, 4, 34),
      control('h', 'Strekens høyde', 64, 34, 90),
      control('r', 'Punktenes størrelse', 40, 22, 54),
      control('q', 'Delingspunkt', 0.333, 0.2, 0.8, 0.01),
    ],
    draw({ g, h, r, q }) {
      const w = 240
      const cut = (w - g) * q
      const y = h / 2 + g + r
      return [circle(w / 2, -y, r), rect(0, -h / 2, cut, h / 2), rect(cut + g, -h / 2, w, h / 2), circle(w / 2, y, r)]
    },
  },
  {
    id: 'F05',
    name: 'Svanen',
    idea: 'En svane glir, «slides», og halsen dens er en S. Fuglen er tegnet med en halvsirkel og et bånd med runde svinger.',
    strengths: 'Eleganse, bevegelse og bokstav i ett levende motiv som er lett å huske og lett å bli glad i.',
    weaknesses: 'Svanemerket er godt kjent i Norden, så avstanden dit må vurderes juridisk. Dyremotiv er et større stilvalg.',
    controls: [
      control('w', 'Halsens tykkelse', 31, 16, 40),
      control('r', 'Halsens sving', 38, 30, 48),
      control('b', 'Kroppens størrelse', 84, 72, 108),
      control('h', 'Halens høyde', 58, 24, 66),
    ],
    draw({ w, r, b, h }) {
      const e = w / 2
      const outer = r + e
      const inner = r - e
      const middle = -r
      const top = middle - 2 * r
      const back = b - outer
      const nape = b - e - 2 * r - 6 + r
      // Halen: ytterkanten fortsetter kroppens runding rett opp og bøyer utover.
      // Innerkanten møter den i spissen med en slakere vinkel, så de aldri krysser.
      const flare = 120
      const lift = Math.asin(h / flare)
      const tipX = -b - flare * (1 - Math.cos(lift))
      const slope = (Math.PI / 2 - lift) * 0.8
      const base = Math.min(b - w - 6, tipX + h / Math.tan(slope / 2))
      const run = base - tipX
      const scoop = (run * run + h * h) / (2 * h)
      return [
        path([nape + 34, top - e])
          .line(nape, top - e)
          .arc(outer, nape, middle + e, 0)
          .line(back, middle + e)
          .arc(inner, b - w, 0, 1)
          .line(base, 0)
          .arc(scoop, tipX, -h, 1)
          .arc(flare, -b, 0, 1)
          .arc(b, b, 0, 0)
          .arc(outer, back, middle - e, 0)
          .line(nape, middle - e)
          .arc(inner, nape, top + e, 1)
          .line(nape + 34 + w, top + e)
          .close(),
      ]
    },
  },
  {
    id: 'F06',
    name: 'Utbryteren',
    idea: 'Tre soner står i strengt rutenett. Den fjerde har løsnet og danser litt. Frihet er bare synlig når resten holder rekken.',
    strengths: 'Humør og personlighet med fire firkanter. Forklarer løftet om kreativ frihet innenfor rammer.',
    weaknesses: 'Bryter med Slaids’ regel om at alt ligger i rutenettet. Fire firkanter må holdes unna andre kjente merker.',
    controls: [
      control('a', 'Rotasjon', 15, -45, 45, 1, '°'),
      gap(14, 4, 28),
      control('s', 'Størrelse', 88, 60, 110),
      control('u', 'Hvor langt den har løsnet', 14, 0, 40),
    ],
    draw({ a, g, s, u }) {
      const side = 240
      const wide = side - s - g
      const loose = rotate(
        [[wide + g, 0], [side, 0], [side, s], [wide + g, s]],
        a,
        [wide + g + s / 2, s / 2],
      )
      return [
        rect(0, 0, wide, wide),
        rect(0, wide + g, wide, side),
        rect(wide + g, s + g, side, side),
        polygon(loose.map(([x, y]) => [x + u * 0.7, y - u])),
      ]
    },
  },
]
