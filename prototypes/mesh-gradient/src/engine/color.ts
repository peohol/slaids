/**
 * Fargehåndtering for mesh-gradienter.
 *
 * Brukeren arbeider i OKLCH (lyshet, fargestyrke, fargetone). Den romlige
 * blandingen mellom knutepunktene skjer i OKLab, som er det kartesiske
 * motstykket: en blanding mellom blått og gult går da rett gjennom
 * fargerommet (via en nøytral tone) i stedet for rundt fargesirkelen via grønt
 * eller rødt, og blandingen er uavhengig av hvilken vei tonen «tilfeldigvis»
 * er lagret.
 *
 * Farger utenfor skjermens fargerom bringes inn ved å redusere fargestyrken
 * med lyshet og tone uendret (kontrollert reduksjon av chroma), ikke ved å
 * klippe RGB-komponentene hver for seg, som forskyver tonen.
 *
 * Samme regler finnes i GLSL i `render/shaders.ts`. Testene i `color.test.ts`
 * holder TypeScript-versjonen fast; skyggeleggeren speiler den linje for linje.
 */

export interface Oklch {
  /** Lyshet, 0–1. */
  l: number
  /** Fargestyrke (chroma), 0 og oppover. Skjermfarger ligger under om lag 0,37. */
  c: number
  /** Fargetone i grader, 0–360 (sirkulær). */
  h: number
}

export interface Oklab {
  l: number
  a: number
  b: number
}

export type Rgb = [number, number, number]
export type Mat3 = [number, number, number, number, number, number, number, number, number]

/** Fargerommene prototypen kan tegne i. */
export type TargetGamut = 'srgb' | 'display-p3'

/** Øvre grense for fargestyrke i redigeringen. Høyere verdier gir ingen nye skjermfarger. */
export const MAX_CHROMA = 0.37

// --- Matriser (Björn Ottosson, «A perceptual color space for image processing») ---

const LINEAR_SRGB_TO_LMS: Mat3 = [
  0.4122214708, 0.5363325363, 0.0514459929,
  0.2119034982, 0.6806995451, 0.1073969566,
  0.0883024619, 0.2817188376, 0.6299787005,
]
const LMS_TO_LINEAR_SRGB: Mat3 = [
  4.0767416621, -3.3077115913, 0.2309699292,
  -1.2684380046, 2.6097574011, -0.3413193965,
  -0.0041960863, -0.7034186147, 1.707614701,
]
const LAB_TO_LMS_CBRT: Mat3 = [
  1, 0.3963377774, 0.2158037573,
  1, -0.1055613458, -0.0638541728,
  1, -0.0894841775, -1.291485548,
]
const LMS_CBRT_TO_LAB: Mat3 = [
  0.2104542553, 0.793617785, -0.0040720468,
  1.9779984951, -2.428592205, 0.4505937099,
  0.0259040371, 0.7827717662, -0.808675766,
]
/** Lineær sRGB → lineær Display P3 (begge D65). */
const LINEAR_SRGB_TO_LINEAR_P3: Mat3 = [
  0.8224621209, 0.1775378791, 0,
  0.0331941989, 0.9668058011, 0,
  0.0170826307, 0.0723974407, 0.9105199286,
]

export function multiplyMat3(a: Mat3, b: Mat3): Mat3 {
  const out = new Array<number>(9)
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      out[row * 3 + col] = a[row * 3] * b[col] + a[row * 3 + 1] * b[3 + col] + a[row * 3 + 2] * b[6 + col]
    }
  }
  return out as Mat3
}

export function applyMat3(m: Mat3, v: Rgb): Rgb {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ]
}

/** Fra LMS til lineære RGB-verdier i hvert av målfargerommene. */
export const LMS_TO_TARGET: Record<TargetGamut, Mat3> = {
  srgb: LMS_TO_LINEAR_SRGB,
  'display-p3': multiplyMat3(LINEAR_SRGB_TO_LINEAR_P3, LMS_TO_LINEAR_SRGB),
}

// --- Konverteringer ---

export function normalizeHue(h: number): number {
  const wrapped = h % 360
  return wrapped < 0 ? wrapped + 360 : wrapped
}

/** Korteste fortegnsavstand fra `from` til `to` rundt fargesirkelen, i (−180, 180]. */
/**
 * Fargen innenfor modellens gyldige område: L 0–1, C 0–`MAX_CHROMA`, tone
 * 0–360. Utenfor området viser skjermen uansett hvitt, svart eller kappet
 * fargestyrke, så den synlige fargen endres ikke.
 */
export function clampOklch({ l, c, h }: Oklch): Oklch {
  return { l: clamp01(l), c: Math.min(MAX_CHROMA, Math.max(0, c)), h: normalizeHue(h) }
}

export function hueDelta(from: number, to: number): number {
  const d = normalizeHue(to - from)
  return d > 180 ? d - 360 : d
}

export function oklchToOklab({ l, c, h }: Oklch): Oklab {
  const rad = (h * Math.PI) / 180
  return { l, a: c * Math.cos(rad), b: c * Math.sin(rad) }
}

/** Akromatiske farger har ingen tone; da beholdes `fallbackHue`, så tonen ikke hopper når fargen får styrke igjen. */
export function oklabToOklch({ l, a, b }: Oklab, fallbackHue = 0): Oklch {
  const c = Math.hypot(a, b)
  const h = c < 1e-7 ? fallbackHue : normalizeHue((Math.atan2(b, a) * 180) / Math.PI)
  return { l, c, h }
}

export function oklabToLinear(lab: Oklab, gamut: TargetGamut = 'srgb'): Rgb {
  const [l_, m_, s_] = applyMat3(LAB_TO_LMS_CBRT, [lab.l, lab.a, lab.b])
  return applyMat3(LMS_TO_TARGET[gamut], [l_ * l_ * l_, m_ * m_ * m_, s_ * s_ * s_])
}

export function linearSrgbToOklab(rgb: Rgb): Oklab {
  const [l, m, s] = applyMat3(LINEAR_SRGB_TO_LMS, rgb)
  const [L, a, b] = applyMat3(LMS_CBRT_TO_LAB, [Math.cbrt(l), Math.cbrt(m), Math.cbrt(s)])
  return { l: L, a, b }
}

/** sRGB og Display P3 deler overføringsfunksjon. */
export function encodeTransfer(linear: number): number {
  const v = Math.abs(linear)
  const encoded = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
  return Math.sign(linear) * encoded
}

export function decodeTransfer(encoded: number): number {
  const v = Math.abs(encoded)
  const linear = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  return Math.sign(encoded) * linear
}

// --- Fargerom og kartlegging ---

/** Toleranse for avrundingsfeil i matrisene. */
const GAMUT_EPSILON = 1e-5

export function inGamut(rgb: Rgb): boolean {
  return rgb.every((v) => v >= -GAMUT_EPSILON && v <= 1 + GAMUT_EPSILON)
}

export function isOklchInGamut(color: Oklch, gamut: TargetGamut = 'srgb'): boolean {
  return color.l >= 0 && color.l <= 1 && inGamut(oklabToLinear(oklchToOklab(color), gamut))
}

/** Antall halveringer i søket etter største fargestyrke; 2⁻¹⁴ av maksimum er langt under det synlige. */
export const GAMUT_SEARCH_STEPS = 14

/**
 * Bringer en OKLab-farge inn i målfargerommet ved å redusere fargestyrken med
 * lyshet og tone uendret. Lysheten holdes først innenfor 0–1 (svart og hvitt
 * har ingen fargestyrke). Returnerer lineære RGB-verdier i 0–1.
 */
export function gamutMapOklab(lab: Oklab, gamut: TargetGamut = 'srgb'): Rgb {
  if (lab.l <= 0) return [0, 0, 0]
  if (lab.l >= 1) return [1, 1, 1]
  const l = lab.l
  const direct = oklabToLinear({ l, a: lab.a, b: lab.b }, gamut)
  if (inGamut(direct)) return clampRgb(direct)
  let lo = 0
  let hi = 1
  for (let i = 0; i < GAMUT_SEARCH_STEPS; i++) {
    const mid = (lo + hi) / 2
    if (inGamut(oklabToLinear({ l, a: lab.a * mid, b: lab.b * mid }, gamut))) lo = mid
    else hi = mid
  }
  return clampRgb(oklabToLinear({ l, a: lab.a * lo, b: lab.b * lo }, gamut))
}

/** Største fargestyrke som vises uendret for gitt lyshet og tone. */
export function maxChromaInGamut(l: number, h: number, gamut: TargetGamut = 'srgb'): number {
  if (l <= 0 || l >= 1) return 0
  let lo = 0
  let hi = MAX_CHROMA * 1.2
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2
    if (isOklchInGamut({ l, c: mid, h }, gamut)) lo = mid
    else hi = mid
  }
  return lo
}

/** OKLCH-fargen slik den faktisk vises: fargestyrken redusert til målfargerommet. */
export function gamutMapOklch(color: Oklch, gamut: TargetGamut = 'srgb'): Oklch {
  if (isOklchInGamut(color, gamut)) return { ...color }
  const l = Math.min(1, Math.max(0, color.l))
  return { l, c: Math.min(color.c, maxChromaInGamut(l, color.h, gamut)), h: color.h }
}

function clampRgb(rgb: Rgb): Rgb {
  return [clamp01(rgb[0]), clamp01(rgb[1]), clamp01(rgb[2])]
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

// --- Hjelpere for grensesnitt og eksport ---

/** 8-bits sRGB for en OKLCH-farge, etter kartlegging inn i sRGB. */
export function oklchToSrgb8(color: Oklch): Rgb {
  const linear = gamutMapOklab(oklchToOklab(color), 'srgb')
  return linear.map((v) => Math.round(encodeTransfer(v) * 255)) as Rgb
}

export function oklchToHex(color: Oklch): string {
  return `#${oklchToSrgb8(color)
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`
}

export function hexToOklch(hex: string, fallbackHue = 0): Oklch | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return null
  const n = Number.parseInt(match[1], 16)
  const rgb: Rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => decodeTransfer(v / 255)) as Rgb
  return oklabToOklch(linearSrgbToOklab(rgb), fallbackHue)
}

/** CSS-uttrykk for fargen, til fargeprøver i grensesnittet. */
export function oklchCss({ l, c, h }: Oklch): string {
  return `oklch(${(l * 100).toFixed(2)}% ${c.toFixed(4)} ${h.toFixed(2)})`
}
