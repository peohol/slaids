import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAxisLockedDrag } from './axisLock'
import { createDemo } from './deck'
import { fadeProgress, moveProgress, panelProgress } from './easing'
import { elementsOf, movableOf, objectOf, outermost, pathTo, revealOrder } from './elements'
import { offsetLimits, resolveKeyframe } from './geometry'
import {
  clearHighlightIn,
  HIGHLIGHT_DIM,
  highlightIn,
  hideIn,
  insertKeyframe,
  newKeyframe,
  opacityOf,
  revealIn,
  revealOneByOne,
  setOpacity,
  setProperty,
  shownOpacity,
  spreadProperty,
  stateOf,
  type Keyframes,
} from './keyframes'
import { Playback, type PlaybackHost, type Position } from './playback'
import { createMagnet } from './snap'
import { EASINGS } from './types'

const demo = createDemo()
const treeOf = (slideId: string) => elementsOf(demo.deck.slides.find((slide) => slide.id === slideId)!)
const cards = treeOf(demo.places.reveal)
const [a, b, c] = revealOrder(cards)
const visible = (frames: Keyframes, id: string) => frames.map((frame) => shownOpacity(frame, cards, id) > 0)

describe('elementhierarkiet', () => {
  it('går fra gruppe til kort til panel til tekst, uten dobbelt nivå for sonen', () => {
    const text = [...cards.values()].find((element) => element.kind === 'panel-text')!
    expect(pathTo(cards, text.id).map((element) => element.kind)).toEqual(['group', 'card', 'panel', 'panel-text'])
    expect(objectOf(cards, text.id)).toBe(a)
    expect(movableOf(cards, text.id)).toBe(a)
  })

  it('leser kortene i rekkefølge, uten slidetittelen', () => {
    expect([a, b, c].map((id) => cards.get(id)!.label)).toEqual(['Kort «Først»', 'Kort «Så»', 'Kort «Til slutt»'])
  })

  it('flytter ikke noe to ganger når både gruppen og et kort i den er valgt', () => {
    const group = cards.get(a)!.parent!
    expect(outermost(cards, [a, group])).toEqual([group])
  })
})

describe('nøkkelbilder', () => {
  it('kopierer tilstanden, men ikke tiden, og endrer bare det ene', () => {
    const first = { ...setOpacity(newKeyframe(), a, 0), duration: 2000 }
    const frames = insertKeyframe([first], 1)
    expect(frames[1].states).toEqual(first.states)
    expect(frames[1].duration).toBe(300)
    const changed = [frames[0], setOpacity(frames[1], a, 50)]
    expect(opacityOf(changed[0], a)).toBe(0)
  })

  it('kopierer det første når et settes inn foran det', () => {
    const frames = insertKeyframe([setOpacity(newKeyframe(), a, 30)], 0)
    expect(opacityOf(frames[0], a)).toBe(30)
  })

  it('etterlater ingenting når alt er tilbakestilt', () => {
    const moved = setProperty(setOpacity(newKeyframe(), a, 0), a, 'offset', { x: 12, edge: 'left' })
    expect(setProperty(setOpacity(moved, a, 100), a, 'offset', {}).states).toEqual({})
  })

  it('bruker bare den ene egenskapen på de etterfølgende', () => {
    const source = setProperty(setOpacity(newKeyframe(), a, 40), a, 'offset', { y: -30 })
    const frames = spreadProperty([newKeyframe(), source, newKeyframe()], 1, [a], 'offset', 'following')
    expect(stateOf(frames[0], a)).toEqual({})
    expect(stateOf(frames[2], a)).toEqual({ y: -30 })
  })
})

describe('hurtigkommandoene', () => {
  it('avdekker tre kort med tre kommandoer', () => {
    let result = revealIn([], 0, cards, [a], true)
    result = revealIn(result.frames, result.index, cards, [b], true)
    result = revealIn(result.frames, result.index, cards, [c], true)
    expect(result.index).toBe(3)
    expect(visible(result.frames, a)).toEqual([false, true, true, true])
    expect(visible(result.frames, b)).toEqual([false, false, true, true])
    expect(visible(result.frames, c)).toEqual([false, false, false, true])
    expect(revealOneByOne([a, b, c]).map((frame) => frame.states)).toEqual(result.frames.map((frame) => frame.states))
  })

  it('henter fram ett kort fra en skjult gruppe uten å ta med resten', () => {
    const group = cards.get(a)!.parent!
    const { frames, index } = revealIn([setOpacity(newKeyframe(), group, 0)], 0, cards, [b], true)
    expect([a, b, c].map((id) => shownOpacity(frames[index], cards, id))).toEqual([0, 100, 0])
    expect(shownOpacity(frames[0], cards, b)).toBe(0)
  })

  it('skjuler også i nøkkelbildene som følger', () => {
    const { frames } = hideIn([newKeyframe(), newKeyframe()], 0, cards, [a], true)
    expect(visible(frames, a)).toEqual([true, false, false])
  })

  it('stopper ved neste skifte, så senere valg består', () => {
    const [shown, hidden] = [newKeyframe(), setOpacity(newKeyframe(), a, 0)]
    const revealed = revealIn([hidden, hidden, hidden, shown, hidden], 0, cards, [a], true)
    expect(visible(revealed.frames, a)).toEqual([false, true, true, true, true, false])
    const concealed = hideIn([shown, shown, hidden, shown], 0, cards, [a], true)
    expect(visible(concealed.frames, a)).toEqual([true, false, false, false, true])
  })

  it('lar forskyvningen stå når noe avdekkes', () => {
    const start = setProperty(setOpacity(newKeyframe(), a, 0), a, 'offset', { y: -30 })
    const { frames, index } = revealIn([start], 0, cards, [a], true)
    expect(stateOf(frames[index], a)).toEqual({ y: -30 })
  })

  it('fremhever, bytter og opphever uten å vise det som er skjult', () => {
    const start = [setOpacity(newKeyframe(), c, 0)]
    const first = highlightIn(start, 0, cards, [a], true)
    expect([a, b, c].map((id) => opacityOf(first.frames[1], id))).toEqual([100, 30, 0])
    const second = highlightIn(first.frames, 1, cards, [b], true)
    expect([a, b, c].map((id) => opacityOf(second.frames[2], id))).toEqual([30, 100, 0])
    const cleared = clearHighlightIn(second.frames, 2, cards, true)
    expect([a, b, c].map((id) => opacityOf(cleared.frames[3], id))).toEqual([100, 100, 0])
  })
})

describe('ny fremheving etter en tidligere', () => {
  const group = cards.get(a)!.parent!
  const panelOfB = cards.get(b)!.children[0]
  const first = highlightIn([setOpacity(newKeyframe(), c, 0)], 0, cards, [a], true)

  it('løfter kortene inni en gruppe som fremheves, men ikke det skjulte', () => {
    const { frames, index } = highlightIn(first.frames, first.index, cards, [group], true)
    expect([a, b, c].map((id) => shownOpacity(frames[index], cards, id))).toEqual([100, 100, 0])
  })

  it('løfter kortet rundt et tittelpanel som fremheves', () => {
    const { frames, index } = highlightIn(first.frames, first.index, cards, [panelOfB], true)
    expect(shownOpacity(frames[index], cards, panelOfB)).toBe(100)
    expect(opacityOf(frames[index], a)).toBe(HIGHLIGHT_DIM)
  })
})

describe('forskyvning', () => {
  const frame = { x: 100, y: 200, width: 400, height: 300 }

  it('går akkurat til utsiden av sliden', () => {
    expect(offsetLimits(frame, { x: 0, y: 0 })).toEqual({ minX: -500, maxX: 1500, minY: -500, maxY: 700 })
    expect(offsetLimits(frame, { x: 50, y: 0 }).minX).toBe(-550)
  })

  it('står rett utenfor kanten også når gruppen rundt er flyttet', () => {
    const group = cards.get(a)!.parent!
    const keyframe = setProperty(setProperty(newKeyframe(), group, 'offset', { x: 60 }), a, 'offset', { edge: 'left' })
    const visuals = resolveKeyframe(cards, keyframe, (id) => (id === a ? frame : id === group ? { ...frame, width: 900 } : null))
    expect(visuals.get(a)!.x + visuals.get(group)!.x + frame.x + frame.width).toBe(0)
  })
})

describe('forløp', () => {
  const samples = Array.from({ length: 101 }, (_, i) => i / 100)

  it.each(EASINGS)('%s begynner på 0, slutter på 1 og toner aldri baklengs', (easing) => {
    expect([moveProgress(easing, 0), moveProgress(easing, 1)]).toEqual([0, 1])
    const fades = samples.map((t) => fadeProgress(easing, t))
    expect(fades.every((value, i) => value >= 0 && value <= 1 && (i === 0 || value >= fades[i - 1]))).toBe(true)
    expect(Math.max(...samples.map((t) => panelProgress(easing, t)))).toBeLessThanOrEqual(1)
  })

  it('går litt forbi målet bare med sprett', () => {
    expect(Math.max(...samples.map((t) => moveProgress('spring', t)))).toBeGreaterThan(1.02)
    expect(Math.max(...samples.map((t) => moveProgress('spring', t)))).toBeLessThan(1.1)
  })
})

describe('festet til midtlinjene', () => {
  it('fester seg nær midten og slipper forbi den', () => {
    const magnet = createMagnet(4)
    expect([10, 45, 55, 70].map((travel) => magnet.pull(travel, [50], 10))).toEqual([10, 50, 50, 70])
  })

  it('velger den nærmeste når flere er innen rekkevidde', () => {
    expect(createMagnet(4).pull(14, [0, 20], 16)).toBe(20)
  })

  it('lar en liten forskyvning stå når draget går på tvers, også med litt skjelving', () => {
    const magnet = createMagnet(4)
    expect([0, 1, -2, 0].map((travel) => magnet.pull(travel, [8], 10))).toEqual([0, 1, -2, 0])
    expect(magnet.pull(5, [8], 10)).toBe(8)
  })

  it('holder det som står på midten fra før', () => {
    expect(createMagnet(4).pull(2, [0], 10)).toBe(0)
  })

  it('flytter ikke elementet på aksen Shift har låst', () => {
    const drag = createAxisLockedDrag()
    const magnet = createMagnet(4)
    for (let i = 0; i < 20; i++) {
      drag.move(5, 1, true, i * 16)
      expect(magnet.pull(drag.y, [8], 10)).toBe(0)
    }
    expect(drag.x).toBeGreaterThan(50)
  })
})

describe('Shift-låsen', () => {
  const moveBy = (drag: ReturnType<typeof createAxisLockedDrag>, dx: number, dy: number, from: number, locked = true) => {
    for (let i = 0; i < 20; i++) drag.move(dx, dy, locked, from + i * 16)
  }

  it('skifter akse underveis og beholder plassen på den forrige', () => {
    const drag = createAxisLockedDrag()
    moveBy(drag, 5, 0.4, 0)
    expect(drag.axis).toBe('x')
    expect(drag.y).toBeLessThan(2)
    const { x } = drag
    moveBy(drag, 0.4, 5, 400)
    expect(drag.axis).toBe('y')
    expect(drag.x - x).toBeLessThan(10)
    expect(drag.y).toBeGreaterThan(60)
  })

  it('gir ingen hopp når Shift slippes', () => {
    const drag = createAxisLockedDrag()
    moveBy(drag, 5, 1, 0)
    const before = { x: drag.x, y: drag.y }
    drag.move(1, 1, false, 340)
    expect(drag.x - before.x).toBeCloseTo(1)
    expect(drag.y - before.y).toBeCloseTo(1)
  })
})

describe('avspilling', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  /** Nøkkelbilde 3 på hver slide er automatisk etter 500 ms; hver overgang tar 300 ms. */
  function setup(start: Position = { slide: 0, keyframe: 0 }) {
    const shown: string[] = []
    const play = (label: string) => (position: Position, done: () => void) => {
      shown.push(`${label} ${position.slide}.${position.keyframe}`)
      const timer = setTimeout(done, 300)
      const stop = () => clearTimeout(timer)
      return {
        finish: () => {
          stop()
          done()
        },
        cancel: stop,
      }
    }
    const host: PlaybackHost = {
      slideCount: () => 2,
      stateCount: () => 4,
      autoWait: ({ keyframe }) => (keyframe === 2 ? 500 : null),
      show: ({ slide, keyframe }) => shown.push(`vis ${slide}.${keyframe}`),
      play: play('spill'),
      playBack: play('tilbake'),
    }
    return { playback: new Playback(host, start), shown }
  }

  it('fullfører på første trykk og går videre på det neste', () => {
    const { playback } = setup()
    playback.next()
    vi.advanceTimersByTime(100)
    playback.next()
    expect([playback.position.keyframe, playback.phase]).toEqual([1, 'waiting'])
    playback.next()
    expect([playback.position.keyframe, playback.phase]).toEqual([2, 'playing'])
  })

  it('spiller det automatiske av seg selv, og stopper der et klikk trengs', () => {
    const { playback } = setup()
    playback.next()
    vi.advanceTimersByTime(300 + 500 + 300 + 10_000)
    expect([playback.position.keyframe, playback.phase]).toEqual([2, 'idle'])
  })

  it('stanser det automatiske når man går tilbake, og tar det opp igjen framover', () => {
    const { playback } = setup()
    playback.next()
    vi.advanceTimersByTime(1200)
    playback.previous()
    vi.advanceTimersByTime(10_000)
    expect(playback.position.keyframe).toBe(1)
    playback.previous()
    vi.advanceTimersByTime(300)
    playback.next()
    vi.advanceTimersByTime(1200)
    expect(playback.position.keyframe).toBe(2)
  })

  it('går til forrige slides siste nøkkelbilde, og videre til neste slides første', () => {
    const { playback } = setup({ slide: 1, keyframe: 0 })
    playback.previous()
    expect(playback.position).toEqual({ slide: 0, keyframe: 3 })
    playback.next()
    expect(playback.position).toEqual({ slide: 1, keyframe: 0 })
  })

  it('etterlater ingen hendelser når den lukkes', () => {
    const { playback, shown } = setup()
    playback.next()
    vi.advanceTimersByTime(400)
    playback.close()
    const before = shown.length
    vi.advanceTimersByTime(10_000)
    expect(shown.length).toBe(before)
    expect(vi.getTimerCount()).toBe(0)
  })
})
