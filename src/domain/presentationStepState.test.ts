import { describe, expect, it } from 'vitest'
import { createCardBody, createNegativeSpace, createImage, createTitledCard, createUntitledCard, createVideo, createSubfield } from './content'
import { createLeaf, createSplit } from './layout'
import { createSection, createSlide } from './presentation'
import {
  DEFAULT_DIM_OPACITY,
  STEP_DEFAULT_MS,
  describeStep,
  elementLabel,
  initialVisibility,
  stepCount,
  stepStateAt,
  stepTiming,
  stepWarnings,
  type StepState,
} from './presentationSteps'
import { paragraphDoc } from './richdoc'
import type { ContentSlide, PresentationStep, PresentationSteps, StepAction } from './types'

/**
 * Sliden alle testene bruker:
 *
 *   rot (x)
 *   ├─ a   kort «Mål»
 *   ├─ gruppe G (y)
 *   │  ├─ b   kort «Metode»
 *   │  └─ gruppe H (x)
 *   │     ├─ c   bilde uten tekst
 *   │     └─ d   kort uten tittel med en lang første linje
 *   ├─ v   video
 *   └─ n   luft
 */
function fixture() {
  const a = createTitledCard('Mål')
  const b = createTitledCard('Metode')
  const c = createImage()
  const d = { ...createUntitledCard(), body: { ...createCardBody(1), subfields: [createSubfield(paragraphDoc('Resultatene viser en tydelig sammenheng mellom dose og effekt'))] } }
  const v = createVideo()
  const n = createNegativeSpace()
  const H = createSplit('x', [1, 1], [createLeaf(c), createLeaf(d)])
  const G = createSplit('y', [1, 1], [createLeaf(b), H])
  const root = createSplit('x', [1, 1, 1, 1], [createLeaf(a), G, createLeaf(v), createLeaf(n)])
  const slide = createSlide({ root })
  return { slide, a: a.id, b: b.id, c: c.id, d: d.id, v: v.id, n: n.id, G: G.id, H: H.id }
}

function withSteps(slide: ContentSlide, actions: StepAction[][], initial?: PresentationSteps['initialVisibility']): ContentSlide {
  const steps: PresentationStep[] = actions.map((list, i) => ({ id: `st-${i + 1}`, actions: list }))
  return { ...slide, presentationSteps: { steps, ...(initial ? { initialVisibility: initial } : {}) } }
}

/** Kort form av en tilstand: «v» synlig, «-» skjult, «f» fremhevet, «d» nedtonet. */
function shape(state: StepState): Record<string, string> {
  return Object.fromEntries(
    [...state].map(([id, entry]) => [id, !entry.visible ? '-' : entry.focused ? 'f' : entry.dimmed ? 'd' : 'v']),
  )
}

function shapes(slide: ContentSlide, ids: Record<string, string>): string[] {
  const name = Object.fromEntries(Object.entries(ids).map(([key, id]) => [id, key]))
  return Array.from({ length: stepCount(slide) + 1 }, (_, k) =>
    Object.entries(shape(stepStateAt(slide, k)))
      .filter(([id]) => id in name)
      .map(([id, mark]) => `${name[id]}${mark}`)
      .join(' '),
  )
}

describe('utgangstilstanden', () => {
  it('viser alt, uten nedtoning, når sliden ikke har trinn – og kjenner bare elementene', () => {
    const f = fixture()
    const state = stepStateAt(f.slide, 0)
    expect([...state.keys()]).toEqual([f.a, f.b, f.c, f.d])
    for (const entry of state.values()) expect(entry).toEqual({ visible: true, focused: false, dimmed: false, opacity: 1 })
    expect(stepCount(f.slide)).toBe(0)
  })

  it('skjuler et element som først avdekkes, direkte eller gjennom en gruppe, og bare det', () => {
    const f = fixture()
    const slide = withSteps(f.slide, [[{ kind: 'reveal', targets: [f.b] }], [{ kind: 'reveal', targets: [f.H] }], [{ kind: 'hide', targets: [f.a] }]])
    const ids = { a: f.a, b: f.b, c: f.c, d: f.d }
    expect(shapes(slide, ids)).toEqual(['av b- c- d-', 'av bv c- d-', 'av bv cv dv', 'a- bv cv dv'])
    expect(initialVisibility(slide).get(f.b)).toEqual({ visible: false, source: 'derived' })
    expect(initialVisibility(slide).get(f.a)).toEqual({ visible: true, source: 'derived' })
  })

  it('følger en eksplisitt overstyring, elementets egen før nærmeste gruppes', () => {
    const f = fixture()
    const slide = withSteps(f.slide, [[{ kind: 'reveal', targets: [f.G] }]], { [f.G]: 'visible', [f.H]: 'hidden', [f.d]: 'visible' })
    const initial = initialVisibility(slide)
    expect(initial.get(f.b)).toEqual({ visible: true, source: 'group' })
    expect(initial.get(f.c)).toEqual({ visible: false, source: 'group' })
    expect(initial.get(f.d)).toEqual({ visible: true, source: 'element' })
    expect(initial.get(f.a)).toEqual({ visible: true, source: 'derived' })
  })
})

describe('trinnene', () => {
  it('lar en fremheving erstatte den forrige, og en oppheving fjerne den', () => {
    const f = fixture()
    const slide = withSteps(f.slide, [
      [{ kind: 'highlight', targets: [f.a] }],
      [{ kind: 'highlight', targets: [f.H] }],
      [{ kind: 'clear-highlight' }],
    ])
    expect(shapes(slide, { a: f.a, b: f.b, c: f.c, d: f.d })).toEqual([
      'av bv cv dv',
      'af bd cd dd',
      'ad bd cf df',
      'av bv cv dv',
    ])
  })

  it('viser aldri noe ved fremheving, og lar et element som avdekkes under en fremheving komme inn nedtonet', () => {
    const f = fixture()
    const slide = withSteps(f.slide, [
      [{ kind: 'highlight', targets: [f.a, f.b] }],
      [{ kind: 'reveal', targets: [f.c] }],
      [{ kind: 'hide', targets: [f.a, f.b] }],
    ])
    expect(shapes(slide, { a: f.a, b: f.b, c: f.c, d: f.d })).toEqual([
      'av bv c- dv',
      'af bf c- dd',
      'af bf cd dd',
      // Ingen fremhevet er synlig lenger, så ingenting er nedtonet.
      'a- b- cv dv',
    ])
  })

  it('lar det nærmeste målet vinne når avdekking og skjuling treffer samme element i ett trinn', () => {
    const f = fixture()
    const slide = withSteps(
      f.slide,
      [
        [{ kind: 'hide', targets: [f.G] }],
        [
          { kind: 'reveal', targets: [f.G] },
          { kind: 'hide', targets: [f.H] },
        ],
        [
          { kind: 'hide', targets: [f.G] },
          { kind: 'reveal', targets: [f.c] },
        ],
      ],
    )
    expect(shapes(slide, { b: f.b, c: f.c, d: f.d })).toEqual(['bv cv dv', 'b- c- d-', 'bv c- d-', 'b- cv d-'])
  })

  it('gir hvert element nøyaktig én faktor: 1, nedtoningen eller 0, aldri et produkt', () => {
    const f = fixture()
    const slide = withSteps(f.slide, [
      [{ kind: 'highlight', targets: [f.G], dimOpacity: 0.4 }],
      [{ kind: 'highlight', targets: [f.c, f.H] }],
      [{ kind: 'hide', targets: [f.b] }, { kind: 'clear-highlight' }],
    ])
    for (let k = 0; k <= stepCount(slide); k += 1) {
      const dims = new Set([1, 0, DEFAULT_DIM_OPACITY, 0.4])
      for (const entry of stepStateAt(slide, k).values()) {
        expect(dims.has(entry.opacity)).toBe(true)
        expect(entry.opacity).toBe(!entry.visible ? 0 : entry.dimmed ? entry.opacity : 1)
      }
    }
    expect(stepStateAt(slide, 1).get(f.a)?.opacity).toBe(0.4)
    expect(stepStateAt(slide, 2).get(f.b)?.opacity).toBe(DEFAULT_DIM_OPACITY)
  })

  it('ignorerer mål som ikke finnes, og holder trinnummeret innenfor sliden', () => {
    const f = fixture()
    const slide = withSteps(f.slide, [[{ kind: 'reveal', targets: ['finnes-ikke', f.v, f.n, f.b] }]])
    expect(shapes(slide, { a: f.a, b: f.b, c: f.c, d: f.d })).toEqual(['av b- cv dv', 'av bv cv dv'])
    expect(stepStateAt(slide, 99)).toEqual(stepStateAt(slide, 1))
    expect(stepStateAt(slide, -3)).toEqual(stepStateAt(slide, 0))
  })

  it('har ingen trinn på andre sider enn ordinære innholdsslides', () => {
    const section = createSection({ title: 'Del' })
    expect(stepCount(section)).toBe(0)
    expect(stepStateAt(section, 0).size).toBe(0)
    expect(stepCount(null)).toBe(0)
  })
})

describe('tidsbruken mellom nabotrinn', () => {
  it('bruker handlingens varighet for synlighet, og fremhevingens for nedtoning, i begge retninger', () => {
    const f = fixture()
    const slide = withSteps(f.slide, [
      [{ kind: 'reveal', targets: [f.b], durationMs: 0 }],
      [
        { kind: 'reveal', targets: [f.c], durationMs: 300 },
        { kind: 'highlight', targets: [f.a], durationMs: 500 },
      ],
      [{ kind: 'hide', targets: [f.d] }, { kind: 'reveal', targets: [f.c] }],
    ])
    expect(stepTiming(slide, 0, 1)).toEqual(new Map([[f.b, 0]]))
    // «Mål» blir fremhevet og var synlig med full dekkevne før: ingenting å animere.
    expect(stepTiming(slide, 1, 2)).toEqual(
      new Map([
        [f.b, 500],
        [f.c, 300],
        [f.d, 500],
      ]),
    )
    expect(stepTiming(slide, 2, 1)).toEqual(stepTiming(slide, 1, 2))
    // Skjuling av et nedtonet element: synligheten byttes, så skjulingens varighet.
    expect(stepTiming(slide, 2, 3)).toEqual(new Map([[f.d, STEP_DEFAULT_MS.hide]]))
  })

  it('er momentan ved hopp over flere trinn og utenfor sliden', () => {
    const f = fixture()
    const slide = withSteps(f.slide, [[{ kind: 'reveal', targets: [f.b] }], [{ kind: 'hide', targets: [f.b] }]])
    expect(stepTiming(slide, 0, 2).size).toBe(0)
    expect(stepTiming(slide, 2, 3).size).toBe(0)
    expect(stepTiming(slide, 1, 1).size).toBe(0)
  })
})

describe('navn og beskrivelser', () => {
  it('kaller et element ved korttittelen, første tekstlinje eller typen, og en gruppe ved innholdet', () => {
    const f = fixture()
    expect(elementLabel(f.slide, f.a)).toBe('Mål')
    expect(elementLabel(f.slide, f.c)).toBe('Bilde')
    const long = elementLabel(f.slide, f.d)
    expect(long.endsWith('…')).toBe(true)
    expect([...long].length).toBeLessThanOrEqual(32)
    expect(elementLabel(f.slide, f.H)).toBe(`gruppe med 2 elementer («Bilde», «${long}»)`)
    expect(elementLabel(f.slide, f.G)).toBe(`gruppe med 3 elementer («Metode», «Bilde» …)`)
    expect(elementLabel(f.slide, 'finnes-ikke')).toBe('ukjent element')
  })

  it('nummererer elementer som ellers ville hett det samme, i lesefølge', () => {
    const first = createUntitledCard()
    const second = createUntitledCard()
    const titled = createTitledCard('Mål')
    const again = createTitledCard('Mål')
    const root = createSplit('x', [1, 1, 1, 1, 1], [createLeaf(first), createLeaf(titled), createLeaf(second), createLeaf(again), createLeaf(createImage())])
    const slide = withSteps(createSlide({ root }), [[{ kind: 'reveal', targets: [second.id] }, { kind: 'highlight', targets: [first.id] }]])
    expect([first, second, titled, again].map((content) => elementLabel(slide, content.id))).toEqual([
      'Kort uten tekst 1',
      'Kort uten tekst 2',
      'Mål 1',
      'Mål 2',
    ])
    expect(elementLabel(slide, root.id)).toBe('gruppe med 5 elementer («Kort uten tekst 1», «Mål 1» …)')
    expect(describeStep(slide, 1)).toBe('Avdekk «Kort uten tekst 2» · Fremhev «Kort uten tekst 1»')
  })

  it('beskriver et trinn ut fra handlingene, i fast rekkefølge', () => {
    const f = fixture()
    const slide = withSteps(f.slide, [
      [
        { kind: 'highlight', targets: [f.c] },
        { kind: 'reveal', targets: [f.a, f.b] },
      ],
      [{ kind: 'clear-highlight' }, { kind: 'hide', targets: [f.a] }],
    ])
    expect(describeStep(slide, 1)).toBe('Avdekk «Mål» og «Metode» · Fremhev «Bilde»')
    expect(describeStep(slide, 2)).toBe('Skjul «Mål» · Opphev fremheving')
    expect(describeStep(slide, 0)).toBe('Utgangstilstand: «Mål» og «Metode» skjult')
    expect(describeStep(f.slide, 0)).toBe('Utgangstilstand: alt vises')
  })
})

describe('varsler', () => {
  it('varsler om det som trolig ikke var meningen, uten å avvise det', () => {
    const f = fixture()
    const slide = withSteps(
      f.slide,
      [
        [{ kind: 'reveal', targets: [f.a] }],
        [{ kind: 'hide', targets: [f.b] }],
        [{ kind: 'hide', targets: [f.b] }],
        [{ kind: 'highlight', targets: [f.b] }],
      ],
      { [f.a]: 'visible', [f.c]: 'hidden' },
    )
    expect(stepWarnings(slide).map((warning) => [warning.code, warning.step, warning.targetIds])).toEqual([
      ['reveal-visible', 1, [f.a]],
      ['hide-hidden', 3, [f.b]],
      ['highlight-hidden-only', 4, [f.b]],
      ['never-shown', null, [f.c]],
    ])
    expect(stepWarnings(f.slide)).toEqual([])
  })
})
