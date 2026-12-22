import type { Easing } from './types'

export const EASING_LABELS: Record<Easing, string> = {
  linear: 'Jevn',
  'ease-in': 'Myk start',
  'ease-out': 'Myk avslutning',
  'ease-in-out': 'Myk start og avslutning',
  spring: 'Sprett',
}

/** Hvor langt spretten går forbi målet: om lag fire prosent. */
const SPRING = 1.1

/** Forløpet for bevegelse. «Sprett» går litt forbi målet og tilbake. */
export function moveProgress(easing: Easing, t: number): number {
  if (t <= 0) return 0
  if (t >= 1) return 1
  switch (easing) {
    case 'linear':
      return t
    case 'ease-in':
      return t ** 3
    case 'ease-out':
      return 1 - (1 - t) ** 3
    case 'ease-in-out':
      return t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2
    case 'spring':
      return 1 + (SPRING + 1) * (t - 1) ** 3 + SPRING * (t - 1) ** 2
  }
}

/** Forløpet for opasitet, skriving og form: aldri forbi målet og aldri baklengs. */
export function fadeProgress(easing: Easing, t: number): number {
  return moveProgress(easing === 'spring' ? 'ease-out' : easing, t)
}

/**
 * Forløpet for tittelpanelet. Panelet står inntil innholdet, så det kan ikke gå
 * forbi målet uten å åpne en glipe; spretten speiles derfor tilbake.
 */
export function panelProgress(easing: Easing, t: number): number {
  const value = moveProgress(easing, t)
  return value > 1 ? 1 - (value - 1) * 1.6 : value
}
