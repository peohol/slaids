import { place } from '../geometry/measure.mjs'
import { halfTurn, hole, polygon, rect } from '../geometry/shapes.mjs'
import { control, gap } from './controls.mjs'
import { monoline, setWord, spell, wordWidth } from './letters.mjs'

/*
 * Andre runde: videre fra D02-v1, altså D02 med større mellomrom. Hvert forslag
 * endrer én ting ved de to flatene, så det går an å se hva som gjør forskjellen.
 */

/** Bredden på flatene i D02. */
const WIDE = 176

/** To flater rundet i hver sin ende. `soft` runder også de rette endene. */
const slides = ({ o, g, p, w = WIDE, r = p / 2, soft = 0 }) => [
  rect(o, 0, o + w, p, [r, soft, soft, r]),
  rect(0, p + g, w, 2 * p + g, [soft, r, r, soft]),
]

export default [
  {
    id: 'G01',
    name: 'Mer luft',
    idea: 'D02-v1 fra første runde, uendret: de to flatene fra D02 med nesten tre ganger så stort mellomrom. Utgangspunktet for alle forslagene i denne familien.',
    strengths: 'Avstanden er blitt en del av formen, og flatene kan ikke gro sammen i små størrelser. Fortsatt bare to flater.',
    weaknesses: 'Jo større mellomrommet er, desto lettere ses to brytere eller piller i stedet for én S.',
    controls: [
      control('o', 'Forskyvning', 0.3, 0, 0.6, 0.01),
      gap(34, 0, 90),
      control('r', 'Avrunding', 0.5, 0, 0.5, 0.01),
      control('p', 'Flatens høyde', 100, 50, 130),
      control('m', 'Myke hjørner i de rette endene', 0, 0, 40),
    ],
    draw: ({ o, g, r, p, m }) => slides({ o: WIDE * o, g, p, r: p * r, soft: m }),
  },
  {
    id: 'G02',
    name: 'Samme akse',
    idea: 'Flatene er skjøvet nøyaktig så langt at de to halvsirklene får sentrum på samme loddrette linje. Øyet følger den ene buen rett over i den andre.',
    strengths: 'Forskyvningen er ikke lenger valgt på øyemål, men følger av formen. S-svingen blir mykere og mer tydelig.',
    weaknesses: 'Bredere enn D02, så den fyller et kvadratisk app-ikon dårligere.',
    controls: [gap(30, 0, 80), control('p', 'Flatens høyde', 100, 60, 130), control('w', 'Flatens bredde', 176, 140, 220)],
    draw: ({ g, p, w }) => slides({ o: w - p, g, p, w }),
  },
  {
    id: 'G03',
    name: 'Den tredje sliden',
    idea: 'Mellomrommet er så stort at det nesten er en slide selv. To fylte flater og én som ennå ikke er laget.',
    strengths: 'Tydeligst budskap om luft og plass av alle i familien. Lett og elegant sammen med navnet.',
    weaknesses: 'Flatene er lavere, så merket blir spinklere enn de andre i 16 px. S-en holdes sammen av mindre.',
    controls: [gap(60, 30, 90), control('p', 'Flatens høyde', 78, 50, 100), control('o', 'Forskyvning', 0.32, 0, 0.6, 0.01)],
    draw: ({ g, p, o }) => slides({ o: 180 * o, g, p, w: 180 }),
  },
  {
    id: 'G04',
    name: 'Én stor runding',
    idea: 'Bare ett hjørne på hver flate er rundet, men til gjengjeld helt ut. Øverst åpner S-en seg, nederst lukker den seg.',
    strengths: 'Fjerner likheten med piller og brytere. Kvartsirkelen gir fart og en egen silhuett.',
    weaknesses: 'Kan minne om et blad eller et seil. S-en leses litt senere enn i D02.',
    controls: [
      gap(30, 0, 80),
      control('o', 'Forskyvning', 0.3, 0, 0.6, 0.01),
      control('r', 'Avrunding', 1, 0.3, 1, 0.01),
      control('p', 'Flatens høyde', 100, 60, 130),
    ],
    draw({ g, o, r, p }) {
      const x = WIDE * o
      return [rect(x, 0, x + WIDE, p, [p * r, 0, 0, 0]), rect(0, p + g, WIDE, 2 * p + g, [0, 0, p * r, 0])]
    },
  },
  {
    id: 'G05',
    name: 'Tre til fem',
    idea: 'Flatene er ikke lenger like. Høydene står i forholdet 3 : 5, og mellomrommet er 1. Overskriften ligger over innholdet.',
    strengths: 'Får hierarki og en tyngde nederst som bokstaven S også har i gode skrifter. Mindre lik noe annet enn to like flater.',
    weaknesses: 'Mister ideen om to like slides, og symmetrien ved en halv omdreining.',
    controls: [
      gap(26, 0, 60),
      control('a', 'Øvre høyde', 78, 40, 130),
      control('b', 'Nedre høyde', 130, 60, 160),
      control('o', 'Forskyvning', 0.34, 0, 0.6, 0.01),
    ],
    draw({ g, a, b, o }) {
      const w = 190
      const x = w * o
      return [rect(x, 0, w + 20, a, [a / 2, 0, 0, a / 2]), rect(0, a + g, w, a + g + b, [0, b / 2, b / 2, 0])]
    },
  },
  {
    id: 'G06',
    name: 'Fire soner',
    idea: 'Hver slide er delt 1 : 2, slik soner deles i Slaids. Forskyvningen er like stor som den lille sonen, så delingen går i én rett linje gjennom begge.',
    strengths: 'Knytter D02 direkte til det produktet gjør. Mellomrommet blir et kors som holder de fire delene samlet.',
    weaknesses: 'Den loddrette spalten gjør at den kan leses som et dollartegn. Fire deler må også bli større enn to før de er like tydelige.',
    controls: [gap(24, 6, 44), control('a', 'Den lille sonen', 62, 50, 90), control('p', 'Flatens høyde', 100, 70, 100)],
    draw({ g, a, p }) {
      const far = 3 * a + g
      const r = p / 2
      return [
        rect(a, 0, 2 * a, p, [r, 0, 0, r]),
        rect(2 * a + g, 0, 4 * a + g, p),
        rect(0, p + g, 2 * a, 2 * p + g),
        rect(2 * a + g, p + g, far, 2 * p + g, [0, r, r, 0]),
      ]
    },
  },
  {
    id: 'G07',
    name: 'Grepet',
    idea: 'Flatene griper om hverandre uten å røre hverandre. Mellomrommet mellom dem svinger seg gjennom merket og er selv en liten S.',
    strengths: 'S-en finnes to ganger, i flatene og i luften. Holder godt sammen og fyller et app-ikon.',
    weaknesses: 'Mer å se på enn to rene flater. Kan gi assosiasjoner til puslespill eller to hender.',
    controls: [
      gap(22, 8, 40),
      control('k', 'Hvor dypt de griper', 34, 0, 40),
      control('o', 'Forskyvning', 60, 40, 80),
    ],
    draw({ g, k, o }) {
      const w = 236
      const h = 230
      const edge = (h - g) / 2
      const upper = [[o, 0], [w, 0], [w, edge + k], [w - o, edge + k], [w - o, edge], [o, edge]]
      const radii = [edge / 2, 0, 0, k, k, edge / 2]
      return [polygon(upper, radii), polygon(halfTurn(upper, [w / 2, h / 2]), radii)]
    },
  },
  {
    id: 'G08',
    name: 'I fart',
    idea: 'De rette endene er skåret på skrå med samme vinkel. Flatene ser ut til å gli forbi hverandre, altså «slides».',
    strengths: 'Gir bevegelse uten piler eller ekstra former. De skrå endene gjør at den ikke leses som brytere.',
    weaknesses: 'Kan trekke mot sport, transport eller bank. Skrå kanter står litt i strid med Slaids’ rette rutenett.',
    controls: [
      control('k', 'Skråsnitt', 30, 0, 60),
      gap(34, 0, 80),
      control('o', 'Forskyvning', 0.32, 0, 0.6, 0.01),
      control('p', 'Flatens høyde', 100, 60, 130),
    ],
    draw({ k, g, o, p }) {
      const x = WIDE * o
      const upper = [[x, 0], [x + WIDE + k, 0], [x + WIDE, p], [x, p]]
      const centre = [(x + WIDE + k) / 2, p + g / 2]
      const radii = [p / 2, 0, 0, p / 2]
      return [polygon(upper, radii), polygon(halfTurn(upper, centre), radii)]
    },
  },
  {
    id: 'G09',
    name: 'Kilen',
    idea: 'Mellomrommet er like bredt hele veien, men går på skrå. Flatene blir smalere mot den rette enden, slik streken i en S gjør.',
    strengths: 'Den skrå spalten er ryggen i S-en, så bokstaven blir tydeligere. Levende uten å bli urolig.',
    weaknesses: 'Mer håndskrevet og mindre streng enn D02. Kan minne om en fugl eller to skosåler.',
    controls: [
      control('k', 'Helning', 24, 0, 40),
      gap(34, 6, 70),
      control('o', 'Forskyvning', 50, 0, 90),
    ],
    draw({ k, g, o }) {
      const w = 186
      const p = 100
      const upper = [[o, 0], [o + w, 0], [o + w, p - k], [o, p + k]]
      const radii = [50, 0, 0, 50 + k / 2]
      return [polygon(upper, radii), polygon(halfTurn(upper, [(o + w) / 2, p + g / 2]), radii)]
    },
  },
  {
    id: 'G10',
    name: 'Tom og fylt',
    idea: 'Den øverste sliden er en ramme som venter på innhold. Den nederste er fylt. Samme form, før og etter.',
    strengths: 'Forteller hva Slaids brukes til med to flater. Kontrasten gjør merket lett å kjenne igjen.',
    weaknesses: 'Rammen må gjøres tykkere under 24 px. Ubalansen kan virke som en feil for den som ikke leser ideen.',
    controls: [
      control('t', 'Rammens tykkelse', 17, 8, 34),
      gap(34, 0, 80),
      control('o', 'Forskyvning', 0.3, 0, 0.6, 0.01),
    ],
    draw({ t, g, o }) {
      const p = 100
      const x = WIDE * o
      const [frame, filled] = slides({ o: x, g, p })
      const inner = p / 2 - t
      return [frame + hole(x + t, t, x + WIDE - t, p - t, [inner, 0, 0, inner]), filled]
    },
  },
  {
    id: 'G11',
    name: 'Skjøvet ut av ruten',
    idea: 'D02 snudd til negativt rom: de to flatene er trukket ut av et kvadrat, én til høyre og én til venstre. Det som står igjen, er S-en.',
    strengths: 'Kompakt, kvadratisk og svært tydelig S. Slektskapet med D02 synes når de to vises sammen.',
    weaknesses: 'Kan også leses som et 5-tall. Går mot en vanlig, kraftig S, og de to flatene er lettere å overse.',
    controls: [
      control('m', 'S-ens tykkelse', 40, 24, 60),
      control('w', 'Bredde', 230, 190, 260),
      control('r', 'Ytre hjørner', 0, 0, 24),
    ],
    draw({ m, w, r }) {
      const h = 230
      const slot = (h - 3 * m) / 2
      const half = [[0, 0], [w, 0], [w, m], [m, m], [m, m + slot], [w, m + slot]]
      const radii = [r, 0, 0, slot / 2, slot / 2, 0]
      return [polygon([...half, ...halfTurn(half, [w / 2, h / 2])], [...radii, ...radii])]
    },
  },
  {
    id: 'G12',
    name: 'Tre lysbilder',
    idea: 'En slide til i midten. Alle tre er like store og flytter seg like langt, som når man blar gjennom en presentasjon.',
    strengths: 'Rekkefølge og rytme i tillegg til S-en. Lett å animere og å bygge ut til mønster.',
    weaknesses: 'Mister noe av enkelheten i D02. Tre flater på skrå kan minne om en trapp eller et menyikon.',
    controls: [
      gap(24, 4, 50),
      control('o', 'Forskyvning per slide', 34, 0, 60),
      control('p', 'Flatens høyde', 62, 40, 80),
    ],
    draw({ g, o, p }) {
      const w = 164
      const r = p / 2
      const step = p + g
      return [
        rect(2 * o, 0, 2 * o + w, p, [r, 0, 0, r]),
        rect(o, step, o + w, step + p),
        rect(0, 2 * step, w, 2 * step + p, [0, r, r, 0]),
      ]
    },
  },
  {
    id: 'G13',
    name: 'Først og sist',
    idea: 'Navnet begynner og slutter med s, og begge er tegnet som D02. Bokstavene mellom dem har samme regel: rette stammer og runding bare på én side.',
    strengths: 'Symbolet er innebygd i navnet, så de to alltid hører sammen. Ordet blir en ramme med innhold i midten.',
    weaknesses: 'De to s-ene er mer åpne enn resten, så ordet kan leses «laid» på avstand. Bokstavformene må finpusses før bruk.',
    controls: [
      control('p', 'S-flatenes høyde', 38, 24, 44),
      control('w', 'Strektykkelse', 30, 18, 36),
      control('o', 'Forskyvning', 22, 8, 36),
      control('m', 'Bokstavavstand', 17, 8, 36),
    ],
    wordmark({ p, w, o, m }) {
      const x = 100
      const wide = 68
      const s = slides({ o, g: x - 2 * p, p, w: wide }).map((d) => place(d, { dy: -x }))
      const middle = spell(monoline({ weight: w, radius: 50, bowl: 92 }), 'laid')
      const start = wide + o + m
      return [
        ...s,
        ...setWord(middle, m).map((d) => place(d, { dx: start })),
        ...s.map((d) => place(d, { dx: start + wordWidth(middle, m) + m })),
      ]
    },
    draw: ({ p, o }) => slides({ o: o * 2, g: 200 - 4 * p, p: p * 2, w: 136 }),
  },
  {
    id: 'G14',
    name: 'Fem ganger fem',
    idea: 'G04-v1 satt på et rutenett med fem ganger fem like ruter. Hver flate er 4 × 2 ruter, og både rundingen, mellomrommet og luften på siden er nøyaktig 1.',
    strengths: 'Ett eneste mål bestemmer hele merket, og helheten er et kvadrat. Alle kanter treffer hele piksler i 64, 128 og 256 px.',
    weaknesses: 'Med bare ett rundet hjørne på hver flate leses S-en litt senere enn i D02. Enkle former krever en grundig likhetssjekk.',
    // Tegnet i ferdig størrelse, så målene er hele tall også i den eksporterte filen.
    scale: 1,
    controls: [
      control('g', 'Mellomrom og sideluft, del av høyden', 0.5, 0.1, 1, 0.01),
      control('r', 'Hjørneradius, del av høyden', 0.5, 0, 1, 0.01),
    ],
    // Kvadratet ligger fast. Høyde, bredde og forskyvning følger av mellomrommet.
    draw({ g, r }) {
      const side = 200
      const p = side / (2 + g)
      const space = p * g
      return [
        rect(space, 0, side, p, [p * r, 0, 0, 0]),
        rect(0, p + space, side - space, side, [0, 0, p * r, 0]),
      ]
    },
  },
]
