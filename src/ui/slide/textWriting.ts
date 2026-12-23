/**
 * Skriveeffekten i et nøkkelbilde (§ 24.2 H): tekst som avdekkes ett tegn om
 * gangen, i leserekkefølge.
 *
 * Teksten er ferdig lagt ut hele tiden, og ingenting i DOM-en endres. Hvert
 * steg er en beskjæring av tekstboksen: linjene som er skrevet, og den
 * gjeldende linjen fram til kanten av det siste tegnet. Kantene måles én gang,
 * før bevegelsen begynner, så linjebrytningen og skriften er de samme i alle
 * steg. Et bilde, en henvisning, en skillelinje og et punktmerke er ett steg
 * hver.
 *
 * En beskjæring på tekstboksen ville tatt bakgrunnseffekten fra aksentpillene i
 * den: de ville endret farge idet siste tegn var skrevet. Med slike piller
 * (`PILL_DOC_CLASS`) beskjæres derfor hver blokk for seg, og en pille lag for
 * lag (`WRITTEN_PROPERTY`). Et sitat eller en tabell med en pille i er åpen
 * (`OPEN_CLASS`): blokkene i den beskjæres hver for seg, og rammen til en celle
 * og merket til et sitat kommer når skrivingen når dem (`REACHED_PROPERTY`).
 */

import { OPEN_CLASS, PILL_DOC_CLASS, REACHED_PROPERTY, WRITTEN_PROPERTY } from './elementPose'

/** Det som avdekkes samlet, selv om det er bygget av flere tegn eller ingen. */
const WHOLE = '.rd-citation, .rd-image-wrapper, .rd-hr'
/** Det som har et merke foran teksten sin: et punkt, et tall eller et sitattegn. */
const MARKED = '.rd-li, .rd-quote'
const CELL = '.rd-th, .rd-td'
/** Det i en åpen del som er tegnet av den selv: en ramme eller et sitattegn. */
const REACHED = `${CELL}, .rd-quote`

/** Hvor langt utenfor boksen sin noe i en tekst kan tegnes (px): et sitattegn, en skygge, en bokstav. */
const OVERHANG = 100
/** Flatene i en beskjæring overlapper så mye (px), så det aldri er en stripe mellom dem. */
const OVERLAP = 0.5
/** Hvor mye kursiv skrift heller: px mot høyre per px oppover fra grunnlinjen. */
const ITALIC_SLANT = 0.22
/** Hvor langt ned i linjen grunnlinjen er. Bare hellingen bruker den. */
const BASELINE = 0.8

/** Et felt i px av tekstboksen. */
export interface Extent {
  left: number
  top: number
  right: number
  bottom: number
}

/** Ett steg: `edge` er hvor langt linjen er skrevet når steget er tatt. */
export interface WritingStep {
  rect: Extent
  edge: number
  /** Om tegnet er kursivt. Da heller kanten, ellers ville toppen av det blitt kuttet. */
  italic?: boolean
  /** Cellen steget er i, når teksten er i en tabell. */
  cell: TableCell | null
}

/** En celle, og cellene før den i den samme tabellen. */
export interface TableCell {
  rect: Extent
  table: Extent
  before: readonly Extent[]
}

/** Tegnene slik et menneske teller dem: en emoji eller en bokstav med aksent er ett. */
export function graphemes(text: string): string[] {
  if (typeof Intl.Segmenter !== 'function') return Array.from(text)
  return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(({ segment }) => segment)
}

interface Line extends Extent {
  cell: TableCell | null
  /** Kanten etter hvert steg: der den krysser `y`, og hvor mye den heller. */
  edges: { x: number; y: number; slant: number }[]
}

/**
 * Stegene delt i linjer. Et tegn hører til linjen så lenge midten av det er
 * over linjens underkant, så hevet og senket tekst ikke begynner en ny linje.
 */
function linesOf(steps: readonly WritingStep[]): Line[] {
  const lines: Line[] = []
  for (const { rect, edge, italic, cell } of steps) {
    const line = lines.at(-1)
    const at = { x: edge, y: rect.top + (rect.bottom - rect.top) * BASELINE, slant: italic ? ITALIC_SLANT : 0 }
    if (line && line.cell === cell && (rect.top + rect.bottom) / 2 < line.bottom) {
      line.top = Math.min(line.top, rect.top)
      line.bottom = Math.max(line.bottom, rect.bottom)
      line.edges.push({ ...at, x: Math.max(edge, line.edges.at(-1)!.x) })
    } else {
      lines.push({ ...rect, cell, edges: [at] })
    }
  }
  return lines
}

const px = (value: number): number => Math.round(value * 100) / 100

/** Feltet som flate, regnet fra hjørnet til `origin`, med høyre kant i `rightAt(y)` når den heller. */
const area = ({ left, top, right, bottom }: Extent, origin: Extent, rightAt = (_y: number) => right): string => {
  const corners = [[left, top], [rightAt(top), top], [rightAt(bottom), bottom], [left, bottom]]
  return `M${corners.map(([x, y]) => `${px(x - origin.left)} ${px(y - origin.top)}`).join('L')}Z`
}

const clip = (areas: readonly string[]): string => `path("${areas.join('')}")`

/** Ingenting og alt, som beskjæring. */
export const UNWRITTEN_CLIP = 'path("M0 0Z")'
export const WRITTEN_CLIP = 'none'

/** Så stort som `box` og stegene i den, med det som kan stikke ut. */
const around = (box: Extent, steps: readonly WritingStep[]): Extent => ({
  left: Math.min(box.left, ...steps.map(({ rect }) => rect.left)) - OVERHANG,
  top: Math.min(box.top, ...steps.map(({ rect }) => rect.top)) - OVERHANG,
  right: Math.max(box.right, ...steps.map(({ rect }) => rect.right)) + OVERHANG,
  bottom: Math.max(box.bottom, ...steps.map(({ rect }) => rect.bottom)) + OVERHANG,
})

/**
 * Beskjæringen av `box` etter hvert steg. Den første er uskrevet, og den siste
 * er hele innholdet.
 *
 * Et lag med bakgrunnseffekt får en maske så stor som beskjæringen. Er den mye
 * større enn boksen, rekker ikke nettleseren å tegne maskene, og teksten
 * blinker. Derfor går ingen flate lenger ut enn innholdet kan nå.
 */
export function writingClips(steps: readonly WritingStep[], box: Extent): string[] {
  const all = around(box, steps)
  const lines = linesOf(steps)
  const clips = [UNWRITTEN_CLIP]
  lines.forEach((line, index) => {
    const { cell } = line
    const column = cell?.rect ?? all
    // Linjene møtes midt mellom tegnene, så det som stikker ut av dem, følger riktig linje.
    const meets = (other: Line | undefined, own: number, theirs: 'top' | 'bottom', edge: number): number =>
      other && other.cell === cell ? (own + other[theirs]) / 2 : edge
    const previous = lines[index - 1]
    const before = previous && cell === null && previous.cell ? (previous.cell.table.bottom + line.top) / 2 : null
    const top = before ?? meets(previous, line.top, 'bottom', column.top)
    const next = lines[index + 1]
    const bottom = cell === null && next?.cell ? (line.bottom + next.cell.table.top) / 2 : meets(next, line.bottom, 'top', column.bottom)
    const written = [
      ...(cell ? [{ ...all, bottom: cell.table.top }, ...cell.before] : []),
      { ...column, bottom: top },
    ].flatMap((extent) => (extent.bottom > extent.top ? [area(extent, box)] : []))
    const current = { ...column, top: Math.max(column.top, top - OVERLAP), bottom }
    line.edges.forEach((edge, at) => {
      const whole = at === line.edges.length - 1
      clips.push(clip([...written, whole ? area(current, box) : area(current, box, (y) => edge.x + (edge.y - y) * edge.slant)]))
    })
  })
  if (steps.length > 0) clips[clips.length - 1] = WRITTEN_CLIP
  return clips
}

/** Regner et felt på skjermen om til px av boksen til `text`. */
function extentIn(text: HTMLElement): (rect: DOMRect) => Extent {
  const origin = text.getBoundingClientRect()
  const unit = origin.width / text.offsetWidth || 1
  return (rect) => ({
    left: (rect.left - origin.left) / unit,
    top: (rect.top - origin.top) / unit,
    right: (rect.right - origin.left) / unit,
    bottom: (rect.bottom - origin.top) / unit,
  })
}

/**
 * Mål stegene i `text`, i px av boksen dens. `starts` får hvor mange steg som er
 * tatt når skrivingen når hvert element.
 */
export function measureWriting(text: HTMLElement, starts?: Map<Element, number>): WritingStep[] {
  const extent = extentIn(text)
  const steps: WritingStep[] = []
  let cell: TableCell | null = null
  let marked = false
  const add = (drawn: DOMRect | undefined, italic = false): void => {
    if (!drawn || drawn.height === 0) return
    const rect = extent(drawn)
    if (marked) steps.push({ rect, edge: rect.left, cell })
    marked = false
    steps.push({ rect, edge: rect.right, italic, cell })
  }
  const range = document.createRange()
  const visit = (node: Node): void => {
    if (node instanceof Text) {
      const italic = node.parentElement !== null && getComputedStyle(node.parentElement).fontStyle !== 'normal'
      let end = 0
      for (const { length } of graphemes(node.data)) {
        range.setStart(node, end)
        end += length
        range.setEnd(node, end)
        add([...range.getClientRects()].at(-1), italic)
      }
      return
    }
    if (!(node instanceof HTMLElement)) return
    starts?.set(node, steps.length)
    if (node.matches(WHOLE)) {
      add(node.getBoundingClientRect())
      return
    }
    if (node.matches(MARKED)) marked = true
    const outer = cell
    if (node.matches(CELL)) {
      const table = node.closest('table')!
      const cells = [...table.querySelectorAll<HTMLElement>(CELL)]
      const rects = cells.slice(0, cells.indexOf(node)).map((one) => extent(one.getBoundingClientRect()))
      cell = { rect: extent(node.getBoundingClientRect()), table: extent(table.getBoundingClientRect()), before: rects }
    }
    node.childNodes.forEach(visit)
    cell = outer
  }
  visit(text)
  return steps
}

/**
 * Bildene i animasjonen fra andelen `from` til andelen `to` av teksten, ett per
 * steg. Hvert står til det neste: et halvt tegn vises aldri. Er `from` midt i
 * et steg, er en bevegelse snudd der, og tegnet den holdt på med, er steget den
 * alt er på vei fra.
 */
export function writingKeyframes(clips: readonly string[], from: number, to: number, property = 'clipPath'): Keyframe[] {
  const last = clips.length - 1
  const direction = Math.sign(to - from)
  const start = direction * Math.ceil(px(direction * from * last))
  const count = Math.abs(Math.round(to * last) - start)
  if (count === 0) return []
  return Array.from({ length: count + 1 }, (_, index) => ({
    [property]: clips[start + index * direction],
    offset: index / count,
    easing: 'step-end',
  }))
}

/** En blokk i teksten, med stegene i den. */
interface WritingBlock {
  box: Extent
  steps: readonly WritingStep[]
}

/**
 * Beskjæringene til blokker som skrives etter hverandre, etter hvert steg i
 * hele teksten. Bare blokken som skrives, har en form. De andre er tomme eller
 * hele, så nettleseren ikke tegner dem på nytt for hvert tegn.
 */
export function blockClips(blocks: readonly WritingBlock[]): string[][] {
  const count = blocks.reduce((sum, { steps }) => sum + steps.length, 0)
  let before = 0
  return blocks.map(({ box, steps }) => {
    const own = steps.length > 0 ? writingClips(steps, box) : [WRITTEN_CLIP]
    const unwritten = Array<string>(before).fill(UNWRITTEN_CLIP)
    before += steps.length
    return [...unwritten, ...own, ...Array<string>(count - before).fill(WRITTEN_CLIP)]
  })
}

/** En del av teksten og bildene i animasjonen som skriver den. */
interface WritingMove {
  element: HTMLElement
  keyframes: Keyframe[]
}

/** Om skrivingen har nådd noe som begynner i steget `start`, etter hvert av de `count` stegene. Etter det siste er alt nådd. */
export const reachedStates = (start: number, count: number): string[] =>
  Array.from({ length: count + 1 }, (_, taken) => (taken > start || taken === count ? '1' : '0'))

/** Delene av teksten i leserekkefølge: hver blokk, og foran innholdet sitt de åpne sitatene og delene av en tabell. */
const partsOf = (parent: Element): HTMLElement[] =>
  [...parent.children].flatMap((part) =>
    part instanceof HTMLElement ? (part.matches(`.${OPEN_CLASS}`) ? [part, ...partsOf(part)] : [part]) : [],
  )

/** Animasjonene som skriver `text` fra andelen `from` til andelen `to`. Alle har samme tid. */
export function writingMoves(text: HTMLElement, from: number, to: number): WritingMove[] {
  const extent = extentIn(text)
  const boxOf = (element: HTMLElement): Extent => extent(element.getBoundingClientRect())
  const starts = new Map<Element, number>()
  const steps = measureWriting(text, starts)
  const move = (element: HTMLElement, states: readonly string[], property?: string): WritingMove[] => {
    const keyframes = writingKeyframes(states, from, to, property)
    return keyframes.length > 0 ? [{ element, keyframes }] : []
  }
  if (!text.matches(`.${PILL_DOC_CLASS}`)) return move(text, writingClips(steps, boxOf(text)))

  const parts = partsOf(text)
  const open = parts.filter((part) => part.matches(`.${OPEN_CLASS}`))
  const blocks = parts.filter((part) => !open.includes(part))
  const clips = blockClips(
    blocks.map((block, index) => {
      const own = steps.slice(starts.get(block), index + 1 < blocks.length ? starts.get(blocks[index + 1]) : undefined)
      // En blokk inne i en celle beskjæres som en vanlig blokk.
      return { box: boxOf(block), steps: block.closest(CELL) ? own.map((step) => ({ ...step, cell: null })) : own }
    }),
  )
  const moves = [
    ...blocks.flatMap((block, index) => move(block, clips[index], block.matches('.rd-heading') ? WRITTEN_PROPERTY : undefined)),
    ...open.filter((part) => part.matches(REACHED)).flatMap((part) => move(part, reachedStates(starts.get(part)!, steps.length), REACHED_PROPERTY)),
  ]
  // Tekstboksen selv er beskåret når teksten er uskrevet i målet.
  return moves.length > 0 ? [{ element: text, keyframes: [{ clipPath: 'none' }, { clipPath: 'none' }] }, ...moves] : []
}
