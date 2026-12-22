/**
 * Skriveeffekten: hvor mye av en tekst som er skrevet, uten at teksten legges
 * om. Teksten står i DOM-en hele tiden, så linjeskift, størrelse og plass er
 * de samme fra første til siste tegn.
 *
 * Bokstavene skjules med et navngitt utvalg (CSS Custom Highlight), som ikke
 * endrer noe i treet. Det som ikke er bokstaver – punkttegn, overskriftspiller,
 * sitatmerker, bilder og kildehenvisninger – skjules med en animasjon som står
 * stille. Ingen av delene gir attributtendringer, så sonens forminsking måler
 * ikke på nytt underveis.
 */

export const UNWRITTEN_HIGHLIGHT = 'kf-unwritten'

const ATOMS = 'li, .rd-heading, .rd-quote, .rd-image-wrapper, .rd-citation, hr, table'

const supported = typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined'
const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('nb', { granularity: 'grapheme' }) : null

function highlight(): Highlight {
  let registered = CSS.highlights.get(UNWRITTEN_HIGHLIGHT)
  if (!registered) {
    registered = new Highlight()
    CSS.highlights.set(UNWRITTEN_HIGHLIGHT, registered)
  }
  return registered
}

interface TextRun {
  node: Text
  /** Plassen til hvert synlige tegn i noden. */
  offsets: number[]
  /** Tegnene foran denne noden. */
  before: number
}

export class TypedText {
  private runs: TextRun[] = []
  private atoms: { element: Element; at: number; hidden: Animation | null }[] = []
  private total = 0
  private range: StaticRange | null = null
  private shown = -1
  private fallback: Animation | null = null
  readonly root: HTMLElement

  constructor(root: HTMLElement) {
    this.root = root
    this.read()
  }

  private read(): void {
    const walker = document.createTreeWalker(this.root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node instanceof Element) {
        if (node.matches(ATOMS)) this.atoms.push({ element: node, at: this.total, hidden: null })
        continue
      }
      const text = node as Text
      const offsets = graphemes(text.data)
      if (offsets.length === 0) continue
      this.runs.push({ node: text, offsets, before: this.total })
      this.total += offsets.length
    }
  }

  /** Om teksten er tegnet på nytt siden den ble lest. */
  get stale(): boolean {
    return this.runs.some((run) => !this.root.contains(run.node)) || (this.runs.length === 0 && this.root.textContent !== '')
  }

  /** `written` fra 0 (ingenting) til 1 (alt). */
  show(written: number): void {
    if (!supported) {
      this.fallback?.cancel()
      this.fallback = written >= 1 ? null : hold(this.root, Math.max(0, written))
      return
    }
    const count = Math.round(this.total * Math.min(1, Math.max(0, written)))
    const complete = written >= 1
    const key = complete ? Infinity : count
    if (key === this.shown) return
    this.shown = key
    this.clearRange()
    if (!complete) {
      const first = this.runs.findIndex((run) => run.before + run.offsets.length > count)
      if (first >= 0) {
        const run = this.runs[first]
        const last = this.runs[this.runs.length - 1]
        this.range = new StaticRange({
          startContainer: run.node,
          startOffset: run.offsets[Math.max(0, count - run.before)],
          endContainer: last.node,
          endOffset: last.node.length,
        })
        highlight().add(this.range)
      }
    }
    for (const atom of this.atoms) {
      const hide = !complete && atom.at >= count
      if (hide === (atom.hidden !== null)) continue
      atom.hidden?.cancel()
      atom.hidden = hide ? hold(atom.element, 0) : null
    }
  }

  dispose(): void {
    this.clearRange()
    for (const atom of this.atoms) atom.hidden?.cancel()
    this.fallback?.cancel()
  }

  private clearRange(): void {
    if (this.range) highlight().delete(this.range)
    this.range = null
  }
}

/** En animasjon som bare holder dekkevnen: ingen stil eller attributt endres. */
function hold(element: Element, opacity: number): Animation {
  const animation = element.animate([{ opacity }, { opacity }], { duration: 1, fill: 'both' })
  animation.finish()
  return animation
}

/** Starten av hvert synlige tegn: en emoji eller en bokstav med aksent er ett. */
export function graphemes(text: string): number[] {
  const starts: number[] = []
  if (segmenter) for (const { index } of segmenter.segment(text)) starts.push(index)
  else for (let index = 0; index < text.length; index += text.codePointAt(index)! > 0xffff ? 2 : 1) starts.push(index)
  return starts
}
