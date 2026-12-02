/**
 * Glatt, deterministisk støy for animasjonen.
 *
 * Modellen er en sum av noen få sinusbølger med tilfeldige (men seedede)
 * frekvenser, faser, amplituder og romlige bølgevektorer – såkalte tilfeldige
 * Fourier-trekk:
 *
 *     S(x, y, τ) = Σₖ aₖ · sin(2π(fₖτ + kₓₖx + k_yₖy) + φₖ)
 *
 * Valget, kort begrunnet:
 *  - Verdien i tidspunkt τ er en lukket formel. Den avhenger ikke av tidligere
 *    bilder eller bildefrekvensen, og samme seed gir alltid samme forløp.
 *  - Den er uendelig glatt (C∞) i både tid og rom, så bevegelsen aldri rykker.
 *  - Frekvensene er usammenlignbare, så forløpet ikke gjentar seg synlig. I
 *    løkkemodus avrundes de til hele omløp per løkke; da er forløpet nøyaktig
 *    periodisk, med samme verdi og hastighet i overgangen.
 *  - Amplitudene normaliseres slik at variansen er 1, og summen er billig å
 *    regne ut (noen titalls sinuser per bilde for hele rutenettet).
 *
 * Perlin- eller simplex-støy ville gitt samme glatthet, men en sømløs løkke
 * krever da et ekstra dimensjonsknep, og spennet er vanskeligere å styre.
 */

import { createRandom, hashInts } from './math'

export interface Wave {
  /** Omløp per tidsenhet ved hastighet 1. */
  frequency: number
  kx: number
  ky: number
  phase: number
  amplitude: number
}

/** Antall bølger per kanal. Fire gir et organisk, ikke-repeterende forløp. */
export const WAVES_PER_CHANNEL = 4
/** Grunnfrekvensen ved hastighet 1: ett omløp på rundt 14 sekunder. */
export const BASE_FREQUENCY = 1 / 14
/** Romlig frekvens (omløp per flatebredde) i den felles delen av støyen. */
export const SPATIAL_FREQUENCY = 0.3

const cache = new Map<string, Wave[]>()
const CACHE_LIMIT = 512

/**
 * Bølgene for én strøm. `spatial` er 0 for en strøm som bare varierer i tid
 * (ett knutepunkts egen støy), ellers den romlige frekvensen.
 */
export function wavesFor(seed: number, stream: number[], spatial: number): Wave[] {
  const key = `${seed}|${stream.join(',')}|${spatial}`
  const hit = cache.get(key)
  if (hit) return hit
  const random = createRandom(hashInts(seed, ...stream))
  const waves: Wave[] = []
  let power = 0
  for (let k = 0; k < WAVES_PER_CHANNEL; k++) {
    // Log-jevnt fordelt mellom 0,55 og 1,6 ganger grunnfrekvensen.
    const frequency = BASE_FREQUENCY * Math.exp(Math.log(0.55) + random() * Math.log(1.6 / 0.55))
    const direction = random() * Math.PI * 2
    const magnitude = spatial * (0.6 + 0.8 * random())
    const amplitude = 0.6 + 0.4 * random()
    power += amplitude * amplitude
    waves.push({
      frequency,
      kx: Math.cos(direction) * magnitude,
      ky: Math.sin(direction) * magnitude,
      phase: random() * Math.PI * 2,
      amplitude,
    })
  }
  // Variansen til en sum av sinuser med tilfeldig fase er Σa²/2; normaliser til 1.
  const norm = Math.sqrt(2 / power)
  for (const w of waves) w.amplitude *= norm
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string)
  cache.set(key, waves)
  return waves
}

/**
 * Tidsskala for én kanal. Uten løkke er klokken τ = hastighet × t og
 * frekvensene urørt. Med løkke på `duration` sekunder runder vi hver frekvens
 * til et helt antall omløp per løkke (minst ett), så S(t + duration) = S(t).
 */
export interface Timing {
  speed: number
  loopDuration: number | null
}

export function effectiveFrequency(frequency: number, timing: Timing): number {
  if (timing.loopDuration === null || timing.speed === 0) return frequency
  const cycles = Math.max(1, Math.round(frequency * timing.speed * timing.loopDuration))
  return cycles / (timing.speed * timing.loopDuration)
}

/** S(x, y, τ) for bølgene. Variansen over tid er 1. */
export function waveSum(waves: Wave[], x: number, y: number, clock: number, timing: Timing): number {
  let sum = 0
  for (const w of waves) {
    const f = effectiveFrequency(w.frequency, timing)
    sum += w.amplitude * Math.sin(2 * Math.PI * (f * clock + w.kx * x + w.ky * y) + w.phase)
  }
  return sum
}

/**
 * Hvor sterkt støyen mettes. Resultatet tanh(G·S) ligger alltid i (−1, 1), så
 * en variasjon på A gir aldri et avvik over A. Med G = 0,75 er typisk avvik
 * rundt halvparten av A, og avvik over 0,9·A forekommer noen få prosent av
 * tiden.
 */
export const NOISE_GAIN = 0.75

/**
 * Normalisert støy i (−1, 1) for én kanal i ett knutepunkt: en felles, romlig
 * glatt del (nabopunktene følger hverandre) blandet med en egen del per punkt.
 * `correlation` er vekten av fellesdelen, 0–1; variansen før metningen er 1
 * uansett blanding.
 */
export function channelNoise(
  seed: number,
  channel: number,
  node: number,
  x: number,
  y: number,
  clock: number,
  timing: Timing,
  correlation: number,
): number {
  const c = Math.min(1, Math.max(0, correlation))
  let s = 0
  if (c > 0) s += Math.sqrt(c) * waveSum(wavesFor(seed, [channel, -1], SPATIAL_FREQUENCY), x, y, clock, timing)
  if (c < 1) s += Math.sqrt(1 - c) * waveSum(wavesFor(seed, [channel, node], 0), x, y, clock, timing)
  return Math.tanh(NOISE_GAIN * s)
}
