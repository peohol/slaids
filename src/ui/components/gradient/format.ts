/**
 * Tall i gradienteditoren slik en norsk leser skriver dem: desimalkomma, og
 * aldri flere desimaler enn gradienten lagrer.
 */

const NUMBER = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 2, useGrouping: false })
/** Proporsjonene lagres med fire desimaler. */
const RATIO = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 4, useGrouping: false })

/** Intl skriver minus som U+2212; et felt skal kunne leses tilbake av `parseNumber`. */
const plainMinus = (text: string) => text.replace('−', '-')

export function formatNumber(value: number): string {
  return plainMinus(NUMBER.format(value))
}

export function formatRatio(value: number): string {
  return plainMinus(RATIO.format(value))
}

export function formatPercent(value: number): string {
  return `${formatNumber(value)} %`
}

/** Et tall skrevet med komma eller punktum, med eller uten prosent- og gradtegn; `null` om det ikke er et tall. */
export function parseNumber(text: string): number | null {
  const cleaned = text.replace(/[%°\s]/g, '').replace(',', '.').replace('−', '-')
  if (cleaned === '' || !/^-?\d*\.?\d+$|^-?\d+\.?$/.test(cleaned)) return null
  const value = Number(cleaned)
  return Number.isFinite(value) ? value : null
}
