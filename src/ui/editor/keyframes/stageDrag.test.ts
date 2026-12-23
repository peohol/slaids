import { describe, expect, it } from 'vitest'
import { TITLE_NODE_ID } from '../../../domain/geometry'
import { cardTitleElementId, cardTitleTextElementId } from '../../../domain/keyframes/elementIds'
import { slideElements } from '../../../domain/keyframes/elements'
import { frameGeometry, type MeasuredBoxes } from '../../../domain/keyframes/offsets'
import { slidePoseAt } from '../../../domain/keyframes/pose'
import { keyframeTestDeck, testSlideOf } from '../../../domain/keyframes/testSlide'
import type { ElementState } from '../../../domain/keyframes/types'
import { draggedTo, movableElement, movableSelection, moveStageDrag, startStageDrag, steppedOffsets } from './stageDrag'

/** Kort A er 728 × 679 på x 48, y 163, med skygge 16 px ut på sidene, 11 opp og 21 ned. */
const { deck, a, b, c, group } = keyframeTestDeck()

function start(states: Record<string, ElementState>, ids: string[], options: { scale?: number; measured?: MeasuredBoxes } = {}) {
  const slide = { ...testSlideOf(deck), keyframes: [{ id: 'k', elements: states }] }
  const input = { slide, geometry: frameGeometry(deck.theme), pose: slidePoseAt(slide, 0)!, measured: options.measured }
  return startStageDrag(input, ids, { x: 0, y: 0, at: 0 }, options.scale ?? 1)
}
const drag = (from: ReturnType<typeof start>, points: [x: number, y: number][], locked = false) =>
  points.reduce((state, [x, y], index) => moveStageDrag(state, { x, y, at: (index + 1) * 16 }, locked), from)

describe('hva et drag flytter', () => {
  const elements = slideElements(deck.slides[1])

  it('er det valgte, eller det nærmeste rundt det som kan forskyves', () => {
    expect(movableElement(elements, a.id)).toBe(a.id)
    expect(movableElement(elements, cardTitleTextElementId(a.id))).toBe(a.id)
    expect(movableElement(elements, group.id)).toBe(group.id)
    expect(movableElement(elements, 'ukjent')).toBeNull()
  })

  it('er bare det ytterste når ett valgt element ligger i et annet', () => {
    expect(movableSelection(elements, [b.id, group.id, cardTitleElementId(a.id)])).toEqual([group.id, a.id])
    expect(movableSelection(elements, [b.id, cardTitleElementId(b.id), c.id])).toEqual([b.id, c.id])
  })
})

describe('et drag', () => {
  it('flytter elementet like langt som pekeren, regnet fra der det stod', () => {
    const [to] = draggedTo(drag(start({ [a.id]: { x: 100, y: -30 } }, [a.id]), [[60, 0], [120, 80]]))
    expect(to).toMatchObject({ id: a.id, values: { x: 220, y: 50 }, live: { x: 120, y: 80 }, middles: [] })
  })

  it('holder høyden mens elementet dras bortover, og fester seg i den når den først er rørt', () => {
    const from = start({ [a.id]: { y: 8 } }, [a.id])
    expect(draggedTo(drag(from, [[200, 2]]))[0].values).toEqual({ x: 200, y: 10 })
    expect(draggedTo(drag(from, [[200, -5]]))[0]).toMatchObject({ values: { x: 200, y: 0 }, middles: [{ axis: 'y' }] })
    // Våken resten av draget, også når bevegelsen er nesten tilbake.
    expect(draggedTo(drag(from, [[200, 20], [200, 1]]))[0].values.y).toBe(0)
  })

  it('tar igjen pekeren når den går forbi midten', () => {
    const from = start({ [a.id]: { x: 100 } }, [a.id])
    expect(draggedTo(drag(from, [[-95, 40]]))[0]).toMatchObject({ values: { x: 0, y: 40 }, middles: [{ axis: 'x' }] })
    expect(draggedTo(drag(from, [[-95, 40], [-115, 40]]))[0]).toMatchObject({ values: { x: -15, y: 40 }, middles: [] })
  })

  it('stanser helt utenfor sliden og lagrer kanten', () => {
    // 48 + 728 + 16 = 792 px til venstre.
    const [to] = draggedTo(drag(start({}, [a.id]), [[-2000, 60]]))
    expect(to).toMatchObject({ values: { x: 'left', y: 60 }, px: { x: -792, y: 60 } })
  })

  it('beholder kanten til draget går tydelig bort fra den', () => {
    const from = start({ [a.id]: { x: 'left' } }, [a.id])
    expect(draggedTo(drag(from, [[6, 100]]))[0].values).toEqual({ x: 'left', y: 100 })
    expect(draggedTo(drag(from, [[92, 100]]))[0].values).toEqual({ x: -700, y: 100 })
  })

  it('følger bare én akse med Shift', () => {
    const [to] = draggedTo(drag(start({}, [a.id]), [[30, 4], [90, 9], [160, 30]], true))
    expect(to.values).toEqual({ x: 160, y: 0 })
  })

  it('flytter flere like langt, hver til sin egen grense, og fester alle når ett er på midten', () => {
    const from = start({ [a.id]: { x: 50 }, [b.id]: { x: 200 } }, [a.id, b.id])
    const [first, second] = draggedTo(drag(from, [[-53, 100]]))
    expect(first).toMatchObject({ values: { x: 0, y: 100 }, middles: [{ axis: 'x' }] })
    expect(second).toMatchObject({ values: { x: 150, y: 100 }, middles: [] })
  })

  it('måler festet i skjermpiksler', () => {
    const from = (scale: number) => start({ [a.id]: { x: 100 } }, [a.id], { scale })
    expect(draggedTo(drag(from(0.5), [[-82, 0]]))[0].values.x).toBe(0)
    expect(draggedTo(drag(from(1), [[-82, 0]]))[0].values.x).toBe(18)
  })

  it('fester en smal tittel både på plassen sin og midt i tittelsonen', () => {
    // Målt 300 px bred helt til venstre: midten er 198, sonens er 800.
    const measured = new Map([[TITLE_NODE_ID, { x: 48, y: 48, width: 300, height: 90 }]])
    const from = start({}, [TITLE_NODE_ID], { measured })
    expect(draggedTo(drag(from, [[595, 0]]))[0]).toMatchObject({ values: { x: 602 }, middles: [{ axis: 'x' }, { axis: 'y' }] })
    expect(draggedTo(drag(from, [[300, 0], [7, 0]]))[0].values.x).toBe(0)
  })

  it('tegner midtlinjen i sonen der gruppen rundt står', () => {
    // B og C deler høyden til A, 679 px, med 48 px luft mellom seg.
    const [to] = draggedTo(start({ [group.id]: { x: 40, y: -20 } }, [b.id]))
    const area = { x: 824 + 40, y: 163 - 20, width: 728, height: (679 - 48) / 2 }
    expect(to.middles).toEqual([{ axis: 'x', area }, { axis: 'y', area }])
  })

  describe('mot slidens midtlinjer', () => {
    const area = { x: 0, y: 0, width: 1600, height: 900 }

    it('fester midten av elementet på midten av sliden, hver akse for seg', () => {
      // Midten av A er 412 × 502,5. Til 800 × 450 er det 388 bortover og 52 oppover i hele piksler.
      const from = start({}, [a.id])
      expect(draggedTo(drag(from, [[380, 200]]))[0]).toMatchObject({ values: { x: 388, y: 200 }, middles: [{ axis: 'x', area }] })
      expect(draggedTo(drag(from, [[200, -60]]))[0]).toMatchObject({ values: { x: 200, y: -52 }, middles: [{ axis: 'y', area }] })
      const [both] = draggedTo(drag(from, [[396, -45]]))
      expect(both.values).toEqual({ x: 388, y: -52 })
      expect(both.middles).toEqual([{ axis: 'x', area }, { axis: 'y', area }])
      expect(draggedTo(drag(from, [[377, 200]]))[0]).toMatchObject({ values: { x: 377 }, middles: [] })
    })

    it('regner fra der elementet står, og holder det som står der fra før', () => {
      const from = start({ [a.id]: { x: 300, y: -52 } }, [a.id])
      expect(draggedTo(drag(from, [[85, 2]]))[0].values).toEqual({ x: 388, y: -52 })
    })

    it('tar med forskyvningen fra gruppen rundt', () => {
      // Midten av B er 1188, og gruppen har flyttet den til 1228: 428 px til venstre.
      const from = start({ [group.id]: { x: 40 } }, [b.id])
      expect(draggedTo(drag(from, [[-425, 200]]))[0]).toMatchObject({ values: { x: -428, y: 200 }, middles: [{ axis: 'x', area }] })
    })

    it('fester hele utvalget når ett av elementene er på midten', () => {
      const [first, second] = draggedTo(drag(start({}, [a.id, b.id]), [[-385, 200]]))
      expect(first).toMatchObject({ values: { x: -388 }, middles: [] })
      expect(second).toMatchObject({ values: { x: -388 }, middles: [{ axis: 'x', area }] })
    })

    it('viser slidens linje der den faller sammen med sonens', () => {
      const measured = new Map([[TITLE_NODE_ID, { x: 48, y: 48, width: 300, height: 90 }]])
      const [to] = draggedTo(drag(start({}, [TITLE_NODE_ID], { measured }), [[600, 100]]))
      expect(to).toMatchObject({ values: { x: 602, y: 100 }, middles: [{ axis: 'x', area }] })
    })
  })
})

describe('piltastene i tallfeltene', () => {
  const step = (states: Record<string, ElementState>, axis: 'x' | 'y', delta: number, measured?: MeasuredBoxes) => {
    const slide = { ...testSlideOf(deck), keyframes: [{ id: 'k', elements: states }] }
    return steppedOffsets({ slide, geometry: frameGeometry(deck.theme), pose: slidePoseAt(slide, 0)!, measured }, Object.keys(states), axis, delta)
  }

  it('flytter hvert element fra sin egen kant', () => {
    // A går til 776 med luft, og 16 px skygge til: grensen er 792. B står 776 lenger til høyre: 1568.
    expect(step({ [a.id]: { x: 'left' }, [b.id]: { x: 'left' } }, 'x', 1)).toEqual({ [a.id]: { x: -791 }, [b.id]: { x: -1567 } })
    expect(step({ [a.id]: { x: 5 }, [b.id]: { x: -20 } }, 'x', 10)).toEqual({ [a.id]: { x: 15 }, [b.id]: { x: -10 } })
  })

  it('gjør ingenting utover fra en kant, og lagrer kanten når den er nådd', () => {
    expect(step({ [a.id]: { x: 'left' } }, 'x', -1)).toEqual({})
    expect(step({ [a.id]: { x: -791 } }, 'x', -1)).toEqual({ [a.id]: { x: 'left' } })
  })

  it('regner kanten til en tittel fra bredden den er tegnet med', () => {
    const drawn = new Map([[TITLE_NODE_ID, { x: 600, y: 40, width: 400, height: 60 }]])
    expect(step({ [TITLE_NODE_ID]: { x: 'left' } }, 'x', 1, drawn)).toEqual({ [TITLE_NODE_ID]: { x: -999 } })
  })
})
