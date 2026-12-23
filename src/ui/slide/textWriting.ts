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
 * lag (`WRITTEN_PROPERTY`).
 */

import { PILL_DOC_CLASS, WRITTEN_PROPERTY } from './elementPose'

/** Det som avdekkes samlet, selv om det er bygget av flere tegn eller ingen. */
const WHOLE = '.rd-citation, .rd-image-wrapper, .rd-hr'
/** Det som har et merke foran teksten sin: et punkt, et tall eller et sitattegn. */
const MARKED = '.rd-li, .rd-quote'
const CELL = '.rd-th, .rd-td'

/** Langt nok utenfor enhver tekstboks på sliden (px) til at ingenting kuttes. */
const FAR = 4000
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

/** Hjørnet beskjæringen regnes fra, i px av tekstboksen. */
export type Origin = Pick<Extent, 'left' | 'top'>
const TEXT_BOX: Origin = { left: 0, top: 0 }

/** Feltet som flate, med høyre kant i `rightAt(y)` når den heller. */
const area = ({ left, top, right, bottom }: Extent, origin = TEXT_BOX, rightAt = (_y: number) => right): string => {
  const corners = [[left, top], [rightAt(top), top], [rightAt(bottom), bottom], [left, bottom]]
  return `M${corners.map(([x, y]) => `${px(x - origin.left)} ${px(y - origin.top)}`).join('L')}Z`
}

const clip = (areas: readonly string[]): string => `path("${areas.join('')}")`

/** Ingenting og alt, som beskjæring. */
export const UNWRITTEN_CLIP = clip([area({ left: 0, top: 0, right: 0, bottom: 0 })])
export const WRITTEN_CLIP = clip([area({ left: -FAR, top: -FAR, right: FAR, bottom: FAR })])

/**
 * Beskjæringen etter hvert steg. Den første er uskrevet, og den siste er hele
 * teksten. `origin` er hjørnet til boksen som beskjæres.
 */
export function writingClips(steps: readonly WritingStep[], origin: Origin = TEXT_BOX): string[] {
  const lines = linesOf(steps)
  const clips = [UNWRITTEN_CLIP]
  lines.forEach((line, index) => {
    const { cell } = line
    const column = cell?.rect ?? { left: -FAR, top: -FAR, right: FAR, bottom: FAR }
    // Linjene møtes midt mellom tegnene, så det som stikker ut av dem, følger riktig linje.
    const meets = (other: Line | undefined, own: number, theirs: 'top' | 'bottom', edge: number): number =>
      other && other.cell === cell ? (own + other[theirs]) / 2 : edge
    const previous = lines[index - 1]
    const before = previous && cell === null && previous.cell ? (previous.cell.table.bottom + line.top) / 2 : null
    const top = before ?? meets(previous, line.top, 'bottom', column.top)
    const next = lines[index + 1]
    const bottom = cell === null && next?.cell ? (line.bottom + next.cell.table.top) / 2 : meets(next, line.bottom, 'top', column.bottom)
    const written = [
      ...(cell ? [{ left: -FAR, top: -FAR, right: FAR, bottom: cell.table.top }, ...cell.before] : []),
      { ...column, bottom: top },
    ].flatMap((extent) => (extent.bottom > extent.top ? [area(extent, origin)] : []))
    const current = { ...column, top: Math.max(column.top, top - OVERLAP), bottom }
    line.edges.forEach((edge, at) => {
      const whole = at === line.edges.length - 1
      clips.push(clip([...written, whole ? area(current, origin) : area(current, origin, (y) => edge.x + (edge.y - y) * edge.slant)]))
    })
  })
  if (steps.length > 0) clips[clips.length - 1] = WRITTEN_CLIP
  return clips
}

/** Mål stegene i `text`, i px av boksen dens. */
export function measureWriting(text: HTMLElement): WritingStep[] {
  const origin = text.getBoundingClientRect()
  const unit = origin.width / text.offsetWidth || 1
  const extent = (rect: DOMRect): Extent => ({
    left: (rect.left - origin.left) / unit,
    top: (rect.top - origin.top) / unit,
    right: (rect.right - origin.left) / unit,
    bottom: (rect.bottom - origin.top) / unit,
  })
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

/** Animasjonene som skriver `text` fra andelen `from` til andelen `to`. Alle har samme tid. */
export function writingMoves(text: HTMLElement, from: number, to: number): { element: HTMLElement; keyframes: Keyframe[] }[] {
  const steps = measureWriting(text)
  if (!text.matches(`.${PILL_DOC_CLASS}`)) {
    const keyframes = writingKeyframes(writingClips(steps), from, to)
    return keyframes.length > 0 ? [{ element: text, keyframes }] : []
  }
  const box = text.getBoundingClientRect()
  const unit = box.width / text.offsetWidth || 1
  const blocks = [...text.children].flatMap((block) => {
    if (!(block instanceof HTMLElement)) return []
    const { left, top } = block.getBoundingClientRect()
    const clips = writingClips(steps, { left: (left - box.left) / unit, top: (top - box.top) / unit })
    const keyframes = writingKeyframes(clips, from, to, block.matches('.rd-heading') ? WRITTEN_PROPERTY : 'clipPath')
    return keyframes.length > 0 ? [{ element: block, keyframes }] : []
  })
  // Tekstboksen selv er beskåret når teksten er uskrevet i målet.
  return blocks.length > 0 ? [{ element: text, keyframes: [{ clipPath: 'none' }, { clipPath: 'none' }] }, ...blocks] : []
}
