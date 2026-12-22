import { describe, expect, it } from 'vitest'
import { createContainer, createImage, createTitledCard, createUntitledCard } from '../content'
import { slideElements } from '../keyframes/elements'
import { keyframesRefusal } from '../keyframes/integrity'
import { createLeaf, createSplit } from '../layout'
import { createPresentation, createSection, createSlide } from '../presentation'
import type { Result } from '../result'
import type { ContentSlide, Keyframe, Presentation, SectionSlide } from '../types'
import {
  clearHighlight,
  hasDimmedContent,
  hideElements,
  highlightElements,
  revealElements,
  revealOneByOne,
  type KeyframeShortcutInput,
} from './keyframeShortcuts'

/**
 * Sliden alle testene bruker:
 *
 *   slidetittel
 *   rot (x)
 *   ├─ a   kort med tittel
 *   ├─ gruppe G (y)
 *   │  ├─ b   bilde
 *   │  └─ c   kort uten tittel
 *   └─ d   beholder med ett tekstfelt
 *
 * Forventningene er opasitetene som lagres, skrevet for hånd fra § 24.2 K.
 */
function fixture(keyframes?: Record<string, number>[]) {
  const a = createTitledCard('A')
  const b = createImage()
  const c = createUntitledCard()
  const d = createContainer()
  const group = createSplit('y', [1, 1], [createLeaf(b), createLeaf(c)])
  const root = createSplit('x', [1, 1, 1], [createLeaf(a), group, createLeaf(d)])
  const ids: Record<string, string> = { root: root.id, G: group.id, a: a.id, b: b.id, c: c.id, d: d.id, title: '__title__' }
  for (const part of ['title', 'title-text', 'body']) ids[`a.${part}`] = `${a.id}#${part}`
  ids['d.field'] = `${d.id}#field:${d.body.subfields[0].id}`
  const slide: ContentSlide = { ...createSlide({ root, title: 'Tittel' }), ...(keyframes ? { keyframes: keyframes.map((each, i) => stored(`k${i + 1}`, each, ids)) } : {}) }
  const deck = createPresentation({ title: 'Dekk' })
  return { ids, deck: { ...deck, slides: [deck.slides[0], slide] } as Presentation, slideId: slide.id }
}

function stored(id: string, opacities: Record<string, number>, ids: Record<string, string>): Keyframe {
  const elements = Object.fromEntries(Object.entries(opacities).map(([name, opacity]) => [ids[name], { opacity }]))
  return Object.keys(elements).length > 0 ? { id, elements } : { id }
}

type Fixture = ReturnType<typeof fixture>

function value(result: Result<Presentation>): Presentation {
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

const keyframesOf = (deck: Presentation, slideId: string): Keyframe[] =>
  (deck.slides.find((slide) => slide.id === slideId) as ContentSlide | SectionSlide).keyframes ?? []

/** Opasitetene som er lagret i hvert nøkkelbilde, med navnene fra tegningen over. */
function opacities({ ids, slideId }: Pick<Fixture, 'ids' | 'slideId'>, deck: Presentation): Record<string, number | undefined>[] {
  const names = new Map(Object.entries(ids).map(([name, id]) => [id, name]))
  return keyframesOf(deck, slideId).map((keyframe) =>
    Object.fromEntries(Object.entries(keyframe.elements ?? {}).map(([id, state]) => [names.get(id) ?? id, state.opacity])),
  )
}

type Command = (deck: Presentation, input: KeyframeShortcutInput & { elementIds: string[] }) => Result<Presentation>

function run(fix: Fixture, command: Command, targets: string[], input: Partial<KeyframeShortcutInput> = {}) {
  const deck = value(command(fix.deck, { slideId: fix.slideId, elementIds: targets.map((name) => fix.ids[name]), ...input }))
  return opacities(fix, deck)
}

describe('Avdekk', () => {
  it('tre kort er tre trykk og gir fire nøkkelbilder', () => {
    const fix = fixture()
    let deck = fix.deck
    for (const name of ['a', 'b', 'c']) deck = value(revealElements(deck, { slideId: fix.slideId, elementIds: [fix.ids[name]] }))
    expect(opacities(fix, deck)).toEqual([{ a: 0, b: 0, c: 0 }, { b: 0, c: 0 }, { c: 0 }, {}])
  })

  it('gir det nye nøkkelbildet id-en som er oppgitt, rett etter det kommandoen sto på', () => {
    const fix = fixture([{}, { d: 0.5 }])
    const deck = value(revealElements(fix.deck, { slideId: fix.slideId, keyframeId: 'k1', elementIds: [fix.ids.a], id: 'ny' }))
    expect(keyframesOf(deck, fix.slideId).map((keyframe) => keyframe.id)).toEqual(['k1', 'ny', 'k2'])
    expect(opacities(fix, deck)).toEqual([{ a: 0 }, {}, { d: 0.5 }])
  })

  it('skjuler bakover bare til forrige skifte', () => {
    expect(run(fixture([{}, { a: 0 }, {}, {}]), revealElements, ['a'], { keyframeId: 'k4' })).toEqual([{}, { a: 0 }, { a: 0 }, { a: 0 }, {}])
  })

  it('et skjult element kommer frem og blir stående til neste skifte', () => {
    expect(run(fixture([{ a: 0 }, { a: 0 }, { a: 0 }, {}, { a: 0 }]), revealElements, ['a'], { keyframeId: 'k1' })).toEqual([
      { a: 0 }, {}, {}, {}, {}, { a: 0 },
    ])
  })

  it('er elementet synlig fra før, står nøkkelbildene etter det nye urørt', () => {
    expect(run(fixture([{}, { a: 0 }]), revealElements, ['a'], { keyframeId: 'k1' })).toEqual([{ a: 0 }, {}, { a: 0 }])
  })

  it('beholder en delvis opasitet elementet har', () => {
    expect(run(fixture([{ a: 0.35 }]), revealElements, ['a'])).toEqual([{ a: 0 }, { a: 0.35 }])
  })

  it('flytter en gruppes skjuling ned til søsknene, i flere ledd', () => {
    expect(run(fixture([{ G: 0 }]), revealElements, ['b'])).toEqual([{ G: 0 }, { c: 0 }])
    expect(run(fixture([{ root: 0 }]), revealElements, ['b'])).toEqual([{ root: 0 }, { a: 0, d: 0, c: 0 }])
  })

  it('en del av et skjult kort kommer frem alene', () => {
    expect(run(fixture([{ a: 0 }]), revealElements, ['a.title-text'])).toEqual([{ a: 0 }, { 'a.body': 0 }])
  })

  it('en gruppe der alt innholdet er skjult hver for seg, regnes som skjult', () => {
    expect(run(fixture([{ b: 0, c: 0 }]), revealElements, ['G'])).toEqual([{ b: 0, c: 0 }, {}])
  })

  it('skriver på beholderen når målet er det enslige delfeltet i den', () => {
    expect(run(fixture(), revealElements, ['d.field'])).toEqual([{ d: 0 }, {}])
  })

  it('ser bort fra et mål som ligger inni et annet mål', () => {
    expect(run(fixture(), revealElements, ['G', 'b'])).toEqual([{ G: 0 }, {}])
  })

  it('rører verken forskyvning, skriveeffekt eller egen timing', () => {
    const fix = fixture([{}])
    const own = { x: 'left' as const, y: 12, motion: { durationMs: 900 } }
    const slide = { ...(fix.deck.slides[1] as ContentSlide), keyframes: [{ id: 'k1', elements: { [fix.ids.a]: own, [fix.ids['a.title-text']]: { written: false as const } } }] }
    const deck = value(revealElements({ ...fix.deck, slides: [fix.deck.slides[0], slide] }, { slideId: fix.slideId, elementIds: [fix.ids.a] }))
    const [first, second] = keyframesOf(deck, fix.slideId)
    expect(first.elements).toEqual({ [fix.ids.a]: { opacity: 0, ...own }, [fix.ids['a.title-text']]: { written: false } })
    // Det nye nøkkelbildet har tilstanden, men ikke timingen, som ellers når et settes inn.
    expect(second.elements).toEqual({ [fix.ids.a]: { x: 'left', y: 12 }, [fix.ids['a.title-text']]: { written: false } })
  })

  it('uten et valgt nøkkelbilde gjelder den det siste, også når feltet er null', () => {
    expect(run(fixture([{ b: 0 }, {}]), revealElements, ['a'], { keyframeId: null as never })).toEqual([{ b: 0, a: 0 }, { a: 0 }, {}])
  })

  it('kan brukes på nøkkelbildet selv', () => {
    expect(run(fixture([{}, {}, {}]), revealElements, ['a'], { keyframeId: 'k3', into: 'this' })).toEqual([{ a: 0 }, { a: 0 }, {}])
  })
})

describe('Avdekk ett og ett', () => {
  it('tar alt innhold i lesefølge, men ikke slidetittelen', () => {
    const fix = fixture()
    expect(opacities(fix, value(revealOneByOne(fix.deck, { slideId: fix.slideId })))).toEqual([
      { a: 0, b: 0, c: 0, d: 0 }, { b: 0, c: 0, d: 0 }, { c: 0, d: 0 }, { d: 0 }, {},
    ])
  })

  it('tar bare elementene som er oppgitt, i den rekkefølgen', () => {
    const fix = fixture()
    const deck = value(revealOneByOne(fix.deck, { slideId: fix.slideId, elementIds: [fix.ids.d, fix.ids.a] }))
    expect(opacities(fix, deck)).toEqual([{ d: 0, a: 0 }, { a: 0 }, {}])
  })
})

describe('Skjul', () => {
  it('skjuler i et nytt nøkkelbilde og til neste skifte', () => {
    expect(run(fixture([{}, {}, { a: 0 }, {}]), hideElements, ['a'], { keyframeId: 'k1' })).toEqual([{}, { a: 0 }, { a: 0 }, { a: 0 }, {}])
  })

  it('er elementet skjult fra før, består det at det kommer frem senere', () => {
    expect(run(fixture([{ a: 0 }, {}]), hideElements, ['a'], { keyframeId: 'k1' })).toEqual([{ a: 0 }, { a: 0 }, {}])
  })

  it('kan brukes på nøkkelbildet selv', () => {
    expect(run(fixture([{}, {}]), hideElements, ['G'], { keyframeId: 'k2', into: 'this' })).toEqual([{}, { G: 0 }])
  })
})

describe('Fremhev', () => {
  it('demper alt annet synlig innhold, bare i det nye nøkkelbildet', () => {
    expect(run(fixture([{}, {}]), highlightElements, ['a'], { keyframeId: 'k1' })).toEqual([{}, { b: 0.3, c: 0.3, d: 0.3 }, {}])
  })

  it('erstatter en tidligere fremheving', () => {
    expect(run(fixture([{ b: 0.3, c: 0.3, d: 0.3 }]), highlightElements, ['b'])).toEqual([{ b: 0.3, c: 0.3, d: 0.3 }, { a: 0.3, c: 0.3, d: 0.3 }])
  })

  it('beholder lavere opasitet, og viser ikke det som er skjult', () => {
    expect(run(fixture([{ b: 0.1, c: 0 }]), highlightElements, ['a'])).toEqual([{ b: 0.1, c: 0 }, { b: 0.1, c: 0, d: 0.3 }])
  })

  it('lar gruppers og delers egen opasitet stå, så faktoren skrives på ett nivå', () => {
    expect(run(fixture([{ G: 0.5, 'a.body': 0.4 }]), highlightElements, ['d'])).toEqual([
      { G: 0.5, 'a.body': 0.4 },
      { G: 0.5, 'a.body': 0.4, a: 0.3, b: 0.3, c: 0.3 },
    ])
  })

  it('en gruppe unntar innholdet i den, og løfter det som var dempet', () => {
    expect(run(fixture([{ b: 0.3, c: 0 }]), highlightElements, ['G'])).toEqual([{ b: 0.3, c: 0 }, { c: 0, a: 0.3, d: 0.3 }])
  })

  it('en del unntar innholdet den hører til', () => {
    expect(run(fixture([{ a: 0.3 }]), highlightElements, ['a.title-text'])).toEqual([{ a: 0.3 }, { b: 0.3, c: 0.3, d: 0.3 }])
  })

  it('slidetittelen demper alt innhold og røres ikke selv', () => {
    expect(run(fixture([{ title: 0.5 }]), highlightElements, ['title'])).toEqual([
      { title: 0.5 },
      { title: 0.5, a: 0.3, b: 0.3, c: 0.3, d: 0.3 },
    ])
  })

  it('et skjult mål vises bare i det nye nøkkelbildet', () => {
    expect(run(fixture([{ a: 0 }, { a: 0 }]), highlightElements, ['a'], { keyframeId: 'k1' })).toEqual([{ a: 0 }, { b: 0.3, c: 0.3, d: 0.3 }, { a: 0 }])
  })

  it('er målet skjult av en gruppe, forblir søsknene skjult i stedet for å dempes', () => {
    expect(run(fixture([{ G: 0 }]), highlightElements, ['b'])).toEqual([{ G: 0 }, { c: 0, a: 0.3, d: 0.3 }])
  })

  it('er målet en skjult del, eller skjult av delen over seg, løftes bare nullene', () => {
    expect(run(fixture([{ 'a.title': 0, 'a.body': 0.4 }]), highlightElements, ['a.title-text'])).toEqual([
      { 'a.title': 0, 'a.body': 0.4 },
      { 'a.body': 0.4, b: 0.3, c: 0.3, d: 0.3 },
    ])
  })
})

describe('Opphev fremheving', () => {
  it('gir alt synlig innhold full opasitet i det nye nøkkelbildet, og lar det skjulte være', () => {
    const fix = fixture([{ a: 0.3, b: 0.8, c: 0, G: 0.5 }, { a: 0.3 }])
    const deck = value(clearHighlight(fix.deck, { slideId: fix.slideId, keyframeId: 'k1' }))
    expect(opacities(fix, deck)).toEqual([{ a: 0.3, b: 0.8, c: 0, G: 0.5 }, { c: 0, G: 0.5 }, { a: 0.3 }])
  })
})

describe('om noe er dempet', () => {
  const dimmed = (state: Record<string, number>): boolean => {
    const { deck, slideId } = fixture([state])
    return hasDimmedContent(slideElements(deck.slides[1] as ContentSlide, deck.theme), keyframesOf(deck, slideId)[0])
  }

  it('gjelder bare synlig innhold, som er det Opphev fremheving endrer', () => {
    expect(dimmed({})).toBe(false)
    expect(dimmed({ b: 0.3 })).toBe(true)
    // Skjult selv, og dempet inni en skjult gruppe.
    expect(dimmed({ b: 0 })).toBe(false)
    expect(dimmed({ G: 0, b: 0.3 })).toBe(false)
    // Grupper, deler og slidetittelen dempes aldri av Fremhev.
    expect(dimmed({ G: 0.3, title: 0.3, 'a.body': 0.3 })).toBe(false)
  })
})

describe('inndelinger', () => {
  it('tittel og undertittel fremheves og avdekkes som annet innhold', () => {
    const section = createSection({ title: 'Del 1', subtitle: 'Om den' })
    const deck = { ...createPresentation({ title: 'Dekk' }), slides: [section] } as Presentation
    const fix = { ids: { title: '__section_title__', subtitle: '__section_subtitle__' }, slideId: section.id }
    const highlighted = value(highlightElements(deck, { slideId: section.id, elementIds: [`${fix.ids.title}#text`] }))
    expect(opacities(fix, highlighted)).toEqual([{}, { subtitle: 0.3 }])
    expect(opacities(fix, value(revealOneByOne(deck, { slideId: section.id })))).toEqual([{ title: 0, subtitle: 0 }, { subtitle: 0 }, {}])
  })
})

describe('avvisninger', () => {
  const fix = fixture([{}])
  const code = (result: Result<Presentation>) => (result.ok ? 'ok' : result.error.code)

  it('sier hva som mangler', () => {
    const target = { slideId: fix.slideId, elementIds: [fix.ids.a] }
    expect(code(revealElements(fix.deck, { ...target, slideId: 'nei' }))).toBe('SLIDE_NOT_FOUND')
    expect(code(revealElements(fix.deck, { ...target, keyframeId: 'nei' }))).toBe('KEYFRAME_NOT_FOUND')
    expect(code(revealElements(fix.deck, { ...target, keyframeId: 'nei', into: 'this' }))).toBe('KEYFRAME_NOT_FOUND')
    expect(code(hideElements(fix.deck, { ...target, elementIds: ['nei'] }))).toBe('INVALID_KEYFRAMES')
    expect(code(hideElements(fix.deck, { ...target, elementIds: [] }))).toBe('INVALID_KEYFRAMES')
    expect(code(hideElements(fix.deck, { ...target, into: 'begge' as never }))).toBe('INVALID_KEYFRAMES')
  })

  it.each([[5], ['a'], [true], [null], [{}], [[5]], [[null]]])('elementIds %j avvises og kaster ikke', (elementIds) => {
    const input = { slideId: fix.slideId, elementIds: elementIds as never }
    for (const command of [revealElements, hideElements, highlightElements, revealOneByOne]) {
      const result = command(fix.deck, input)
      expect(!result.ok && result.error).toMatchObject({ code: 'INVALID_KEYFRAMES', details: { slideId: fix.slideId } })
    }
    // Opphev har ingen mål, så et slikt felt betyr ingenting.
    expect(code(clearHighlight(fix.deck, input))).toBe('ok')
  })

  it('målene må være oppgitt, unntatt for ett og ett', () => {
    for (const command of [revealElements, hideElements, highlightElements]) {
      expect(code(command(fix.deck, { slideId: fix.slideId } as never))).toBe('INVALID_KEYFRAMES')
    }
    expect(code(revealOneByOne(fix.deck, { slideId: fix.slideId }))).toBe('ok')
  })

  it('går ikke over grensen på 60 nøkkelbilder', () => {
    const full = fixture(Array.from({ length: 60 }, () => ({})))
    expect(code(clearHighlight(full.deck, { slideId: full.slideId }))).toBe('INVALID_KEYFRAMES')
  })
})

describe('presentasjonstrinn', () => {
  it('gjøres om til nøkkelbilder av den første kommandoen', () => {
    const fix = fixture()
    const slide: ContentSlide = {
      ...(fix.deck.slides[1] as ContentSlide),
      presentationSteps: { steps: [{ id: 'st1', actions: [{ kind: 'reveal', targets: [fix.ids.a] }] }] },
    }
    const deck = value(revealElements({ ...fix.deck, slides: [fix.deck.slides[0], slide] }, { slideId: slide.id, elementIds: [fix.ids.b] }))
    expect(opacities(fix, deck).map(({ a, b }) => [a, b])).toEqual([[0, 0], [undefined, 0], [undefined, undefined]])
    expect((deck.slides[1] as ContentSlide).presentationSteps).toBeUndefined()
  })
})

/* ------------------------------------------------------------------ *
 * Invarianter over tilfeldige sekvenser
 * ------------------------------------------------------------------ */

/** Elementet og alt over det. */
function chain(slide: ContentSlide, id: string): string[] {
  const parentId = slideElements(slide).find((element) => element.id === id)!.parentId
  return parentId === null ? [id] : [id, ...chain(slide, parentId)]
}

/** Samlet opasitet, regnet uavhengig av kommandoene. */
const total = (slide: ContentSlide, keyframe: Keyframe, id: string): number =>
  chain(slide, id).reduce((product, each) => product * (keyframe.elements?.[each]?.opacity ?? 1), 1)

describe('egenskaper ved kommandoene', () => {
  // En liten lineær kongruensgenerator, så en feil kan gjentas.
  let seed = 24
  const random = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  const targets = ['a', 'b', 'c', 'd', 'a.title', 'a.title-text', 'a.body']

  it('målet vises, bare det valgte kommer frem, og sekvensen er alltid gyldig', () => {
    for (let round = 0; round < 300; round += 1) {
      const names = ['root', 'G', ...targets, 'title']
      const fix = fixture(
        Array.from({ length: 1 + random(4) }, () =>
          Object.fromEntries(names.filter(() => random(3) === 0).map((name) => [name, [0, 0.3, 0.8][random(3)]])),
        ),
      )
      const before = keyframesOf(fix.deck, fix.slideId)
      const at = random(before.length)
      const target = fix.ids[targets[random(targets.length)]]
      const command = [revealElements, highlightElements][random(2)]
      const deck = value(command(fix.deck, { slideId: fix.slideId, keyframeId: before[at].id, elementIds: [target], id: 'ny' }))
      const slide = deck.slides[1] as ContentSlide
      const after = keyframesOf(deck, fix.slideId)
      const where = `runde ${round}`
      expect(keyframesRefusal(slide, after), where).toBeNull()
      const fresh = after[at + 1]
      expect(fresh.id, where).toBe('ny')
      expect(total(slide, fresh, target), where).toBeGreaterThan(0)
      for (const { id } of slideElements(slide)) {
        const sameBranch = chain(slide, id).includes(target) || chain(slide, target).includes(id)
        if (!sameBranch && total(slide, before[at], id) === 0) expect(total(slide, fresh, id), `${where}: ${id}`).toBe(0)
      }
      if (command === highlightElements) {
        expect(after.filter((keyframe) => keyframe.id !== 'ny'), where).toEqual(before)
        for (const name of ['a', 'b', 'c', 'd']) {
          if (!target.startsWith(fix.ids[name])) expect(total(slide, fresh, fix.ids[name]), where).toBeLessThanOrEqual(0.3)
        }
      }
    }
  })
})
