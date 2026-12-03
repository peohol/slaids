/**
 * Bildefrekvensen slik nettleseren faktisk leverer den: tiden mellom
 * påfølgende `requestAnimationFrame`. Brukes både av tallet i panelet og av
 * målingene (`window.__lab.measure`, se `measure.mjs`).
 */

export interface FrameStats {
  frames: number
  seconds: number
  fps: number
  /** Gjennomsnittlig tid mellom bilder, ms. */
  meanMs: number
  /** 95-persentilen av tiden mellom bilder, ms. */
  p95Ms: number
  /** Bilder som tok over 50 ms (tydelig hakking). */
  longFrames: number
}

export function frameStats(intervals: number[]): FrameStats {
  const sorted = [...intervals].sort((a, b) => a - b)
  const total = intervals.reduce((sum, ms) => sum + ms, 0)
  const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0
  return {
    frames: intervals.length,
    seconds: total / 1000,
    fps: total > 0 ? (intervals.length * 1000) / total : 0,
    meanMs: intervals.length ? total / intervals.length : 0,
    p95Ms: p95,
    longFrames: intervals.filter((ms) => ms > 50).length,
  }
}

/** Mål i `ms` millisekunder. */
export function measureFrames(ms: number): Promise<FrameStats> {
  return new Promise((resolve) => {
    const intervals: number[] = []
    let last: number | null = null
    const end = performance.now() + ms
    const tick = (now: number) => {
      if (last !== null) intervals.push(now - last)
      last = now
      if (now < end) requestAnimationFrame(tick)
      else resolve(frameStats(intervals))
    }
    requestAnimationFrame(tick)
  })
}
