/**
 * Shift-låsen under et drag: bevegelsen følger bare den aksen hånden sist
 * beveget seg langs.
 *
 * Posisjonen bygges av forflytningene, ikke av avstanden til startpunktet. Når
 * låsen skifter akse, eller Shift trykkes eller slippes midt i, fortsetter
 * objektet derfor alltid fra der det står.
 */

export type Axis = 'x' | 'y'

/** Hvor langt tilbake retningen leses, i ms. */
const WINDOW_MS = 110
/** Minste bevegelse i vinduet før en akse velges, i skjermpiksler. */
const MIN_TRAVEL = 5
/** Så mye lengre må den andre aksen være før låsen skifter; nær 45° står den. */
const SWITCH_RATIO = 1.8

interface Sample {
  dx: number
  dy: number
  at: number
}

export interface AxisLockedDrag {
  /** Samlet forflytning som skal brukes, i de samme enhetene som `move` får. */
  readonly x: number
  readonly y: number
  readonly axis: Axis | null
  move(dx: number, dy: number, locked: boolean, at: number): void
}

export function createAxisLockedDrag(): AxisLockedDrag {
  let x = 0
  let y = 0
  let axis: Axis | null = null
  let samples: Sample[] = []

  const choose = (): Axis | null => {
    // Netto forflytning i vinduet: små rykk fram og tilbake teller ikke.
    const net = samples.reduce((sum, sample) => ({ x: sum.x + sample.dx, y: sum.y + sample.dy }), { x: 0, y: 0 })
    const horizontal = Math.abs(net.x)
    const vertical = Math.abs(net.y)
    if (Math.max(horizontal, vertical) < MIN_TRAVEL) return axis
    if (axis === null) return horizontal >= vertical ? 'x' : 'y'
    if (axis === 'x' && vertical > horizontal * SWITCH_RATIO) return 'y'
    if (axis === 'y' && horizontal > vertical * SWITCH_RATIO) return 'x'
    return axis
  }

  return {
    get x() {
      return x
    },
    get y() {
      return y
    },
    get axis() {
      return axis
    },
    move(dx, dy, locked, at) {
      samples = [...samples.filter((sample) => at - sample.at <= WINDOW_MS), { dx, dy, at }]
      if (!locked) {
        axis = null
        x += dx
        y += dy
        return
      }
      axis = choose()
      if (axis === 'x') x += dx
      else if (axis === 'y') y += dy
    },
  }
}
