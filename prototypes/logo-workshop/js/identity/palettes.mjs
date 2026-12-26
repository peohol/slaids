/*
 * Fargepaletter til det valgte symbolet, G14. Hver palett sier hvordan logoen ser
 * ut på tre flater: hvit, mørk og palettens egen merkeflate.
 *
 * `upper` og `lower` er de to flatene i symbolet, `text` er navnet. Med `blend`
 * går fargen gradvis fra `upper` til `lower` på tvers av hele symbolet.
 *
 * @typedef {{ ground: string, upper: string, lower: string, text: string }} Surface
 * @typedef {{ id: string, name: string, idea: string, blend?: boolean, surfaces: Record<'light' | 'dark' | 'brand', Surface> }} Palette
 */
const WHITE = '#ffffff'
const NIGHT = '#14171a'

const on = (ground, upper, lower, text) => ({ ground, upper, lower, text })
const onWhite = (...colors) => on(WHITE, ...colors)
const onNight = (upper, lower, text = WHITE) => on(NIGHT, upper, lower, text)

/** @type {Palette[]} */
export const palettes = [
  {
    id: 'P01',
    name: 'Blekk',
    idea: 'Bare svart og hvitt. Lar lysbildene til brukeren eie fargene.',
    surfaces: { light: onWhite(NIGHT, NIGHT, NIGHT), dark: onNight(WHITE, WHITE), brand: on('#e9ebee', NIGHT, NIGHT, NIGHT) },
  },
  {
    id: 'P02',
    name: 'Slaids-blå',
    idea: 'Blåfargen som allerede er i knapper og valg i appen. Gjenkjennelig fra første dag.',
    surfaces: { light: onWhite('#2f6fe0', '#2f6fe0', NIGHT), dark: onNight('#5b9bff', '#5b9bff'), brand: on('#2f6fe0', WHITE, WHITE, WHITE) },
  },
  {
    id: 'P03',
    name: 'Signalrød',
    idea: 'Én varm, klar farge. Synes på lang avstand og skiller seg fra de mange blå verktøyene.',
    surfaces: { light: onWhite('#dc2d1a', '#dc2d1a', NIGHT), dark: onNight('#ff5846', '#ff5846'), brand: on('#dc2d1a', WHITE, WHITE, WHITE) },
  },
  {
    id: 'P04',
    name: 'Blått i to toner',
    idea: 'De to flatene har samme kulør, men ulik lyshet. Den ene ligger foran den andre uten noen skygge.',
    surfaces: { light: onWhite('#1743b8', '#5488f2', '#0f1f4b'), dark: onNight('#a9c7ff', '#4a83ff'), brand: on('#123a9e', '#a9c7ff', WHITE, WHITE) },
  },
  {
    id: 'P05',
    name: 'Blått og korall',
    idea: 'Kald og varm, som før og etter. Sterkest forskjell på de to flatene.',
    surfaces: { light: onWhite('#2347d9', '#f0523a', '#141b3a'), dark: onNight('#7c9bff', '#ff8a70'), brand: on('#2347d9', WHITE, '#ff9d85', WHITE) },
  },
  {
    id: 'P06',
    name: 'Skog og lime',
    idea: 'Dyp grønn med en frisk topp. Rolig på hvitt, levende på mørkt.',
    surfaces: { light: onWhite('#0f4d3a', '#5f9a14', '#0b3327'), dark: onNight('#b8f04a', '#e9ffd0'), brand: on('#0f4d3a', '#c4f25a', WHITE, WHITE) },
  },
  {
    id: 'P07',
    name: 'Petrol og rav',
    idea: 'Voksen og varm. Rav er nok til å gi liv uten å rope.',
    surfaces: { light: onWhite('#0b5a66', '#c67c00', '#0a3f47'), dark: onNight('#4fc3cf', '#ffc04d'), brand: on('#0b5a66', '#ffc04d', WHITE, WHITE) },
  },
  {
    id: 'P08',
    name: 'Plomme og fersken',
    idea: 'Mørk og myk. Nærmere et forlag enn et kontorprogram.',
    surfaces: { light: onWhite('#5a1f4a', '#dd6240', '#3d1433'), dark: onNight('#ffb296', '#f6e4ee'), brand: on('#5a1f4a', '#ffb296', WHITE, WHITE) },
  },
  {
    id: 'P09',
    name: 'Gul flate',
    idea: 'Symbolet er alltid svart eller hvitt, og gult er flaten det står på. Svært synlig som app-ikon.',
    surfaces: { light: onWhite(NIGHT, NIGHT, NIGHT), dark: onNight('#ffd02e', WHITE), brand: on('#ffd02e', NIGHT, NIGHT, NIGHT) },
  },
  {
    id: 'P10',
    name: 'Fiolett og sitron',
    idea: 'Uvant par med høy kontrast. Ungt og selvsikkert.',
    surfaces: { light: onWhite('#4a35c9', '#4a35c9', '#1c1550'), dark: onNight('#ddf25c', '#a99cff'), brand: on('#4a35c9', '#e3f56a', WHITE, WHITE) },
  },
  {
    id: 'P11',
    name: 'Marine og turkis',
    idea: 'Trygg og ryddig, med turkis fra kanten på valgte faner i Slaids.',
    surfaces: { light: onWhite('#0c2340', '#0f9485', '#0c2340'), dark: onNight(WHITE, '#3fd6c3'), brand: on('#0c2340', WHITE, '#3fd6c3', WHITE) },
  },
  {
    id: 'P12',
    name: 'Rosa og rødt',
    idea: 'To farger som egentlig ikke skal stå sammen, og som derfor blir husket.',
    surfaces: { light: onWhite('#c4122f', '#ec5a88', '#3a0713'), dark: onNight('#ff9dbb', '#ff4b66'), brand: on('#ffb3ca', '#c4122f', '#c4122f', '#7d0a1f') },
  },
  {
    id: 'P13',
    name: 'Soloppgang',
    idea: 'Én gradient går gjennom begge flatene, så de hører sammen også når de er skjøvet fra hverandre.',
    blend: true,
    surfaces: { light: onWhite('#e0265c', '#e07000', '#2a1220'), dark: onNight('#ff5c86', '#ffb44a'), brand: on('#2a1220', '#ff5c86', '#ffb44a', WHITE) },
  },
  {
    id: 'P14',
    name: 'Nordlys',
    idea: 'Fra petrol til lysegrønt. Nordisk uten å bruke flagg eller fjell.',
    blend: true,
    surfaces: { light: onWhite('#0a6b7c', '#3a9d4a', '#0c2a30'), dark: onNight('#37b7c9', '#b6f06a'), brand: on('#07333b', '#37b7c9', '#b6f06a', WHITE) },
  },
  {
    id: 'P15',
    name: 'Blåtime',
    idea: 'Den blå fargen i appen gjort om til lys: mørkere øverst, klarere nederst.',
    blend: true,
    surfaces: { light: onWhite('#1b3fd1', '#0f95d2', '#0f1d4a'), dark: onNight('#5b7dff', '#5fd4ff'), brand: on('#1b3fd1', WHITE, '#8fe0ff', WHITE) },
  },
]

export const SURFACES = [['light', 'Hvit flate'], ['dark', 'Mørk flate'], ['brand', 'Merkeflate']]
export const COLOR_ROLES = [['upper', 'Øvre form'], ['lower', 'Nedre form'], ['text', 'Navnet'], ['ground', 'Bakgrunn']]
export const paletteById = (id) => palettes.find((palette) => palette.id === id)

/** Kontrast etter WCAG 2.1, fra 1 til 21. */
export function contrast(a, b) {
  const luminance = (hex) => {
    const [r, g, blue] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue
  }
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}
