import { describe, expect, it } from 'vitest'
import { draggedOffset, isDrag, snapStop, snapStops, wakes } from './dragOffset'

describe('trykk eller drag', () => {
  it('skiller ved fire skjermpiksler, uansett retning', () => {
    expect(isDrag({ x: 10, y: 10 }, { x: 13, y: 12 })).toBe(false) // 3,6 px
    expect(isDrag({ x: 10, y: 10 }, { x: 7, y: 7 })).toBe(true) // 4,2 px
    expect(isDrag({ x: 10, y: 10 }, { x: 10, y: 14 })).toBe(true)
  })
})

describe('magneten mot midtlinjene', () => {
  const zone = { x: 100, y: 200, width: 600, height: 400 }

  it('er på den ordinære plassen for innhold som fyller sonen, regnet fra der draget startet', () => {
    expect(snapStops('x', 0, zone, zone)).toEqual([0])
    expect(snapStops('y', -30, zone, zone)).toEqual([30])
  })

  it('er også midt i sonen for noe som står til siden i den', () => {
    // En pille på 200 px til venstre: midten er 200, sonens er 400.
    const pill = { x: 100, y: 200, width: 200, height: 400 }
    expect(snapStops('x', 50, pill, zone)).toEqual([-50, 150])
    expect(snapStops('y', 0, pill, zone)).toEqual([0])
  })

  it('fester innenfor 10 skjermpiksler, uansett hvor stor sliden vises', () => {
    expect(snapStop(20, [30], 1, true)).toBe(30)
    expect(snapStop(40, [30], 1, true)).toBe(30)
    expect(snapStop(19, [30], 1, true)).toBeNull()
    // I halv størrelse er 10 skjermpiksler 20 på sliden.
    expect(snapStop(50, [30], 0.5, true)).toBe(30)
    expect(snapStop(51, [30], 0.5, true)).toBeNull()
  })

  it('velger det nærmeste stoppet, uansett rekkefølge', () => {
    expect(snapStop(14, [10, 20], 1, true)).toBe(10)
    expect(snapStop(14, [20, 10], 1, true)).toBe(10)
    expect(snapStop(17, [10, 20], 1, true)).toBe(20)
  })

  it('drar ikke i en akse draget ikke har beveget seg langs, men holder det som står på midten', () => {
    // Forskjøvet 6 px nedover, og dratt bortover: høyden skal stå.
    expect(snapStop(0, [-6], 1, false)).toBeNull()
    expect(snapStop(-3, [-6], 1, false)).toBeNull()
    expect(snapStop(2, [0], 1, false)).toBe(0)
    expect(snapStop(11, [0], 1, false)).toBeNull()
  })

  it('våkner etter fire skjermpiksler langs aksen', () => {
    expect(wakes(3, 1)).toBe(false)
    expect(wakes(-4, 1)).toBe(true)
    expect(wakes(7, 0.5)).toBe(false)
    expect(wakes(8, 0.5)).toBe(true)
  })
})

describe('forskyvningen et drag gir', () => {
  // Et bilde på x 100, y 200 med bredde 400 og høyde 300 på 1600 × 900.
  const x = { min: -500, max: 1500 }
  const y = { min: -500, max: 700 }

  it('er hele piksler regnet fra der elementet stod', () => {
    expect(draggedOffset('x', { stored: 0, px: 0 }, 12.4, x)).toBe(12)
    expect(draggedOffset('y', { stored: -30, px: -30 }, 10.2, y)).toBe(-20)
    expect(draggedOffset('y', { stored: -30, px: -30 }, 30, y)).toBe(0)
  })

  it('blir kantnavnet når elementet er helt utenfor, og et tall rett før', () => {
    expect(draggedOffset('x', { stored: 0, px: 0 }, -499, x)).toBe(-499)
    expect(draggedOffset('x', { stored: 0, px: 0 }, -500, x)).toBe('left')
    expect(draggedOffset('x', { stored: 0, px: 0 }, 5000, x)).toBe('right')
    expect(draggedOffset('y', { stored: 0, px: 0 }, -900, y)).toBe('top')
    expect(draggedOffset('y', { stored: 100, px: 100 }, 600, y)).toBe('bottom')
  })

  it('beholder kantforankringen på en akse draget ikke rører', () => {
    expect(draggedOffset('x', { stored: 'left', px: -500 }, 0, x)).toBe('left')
    expect(draggedOffset('x', { stored: 'left', px: -500 }, 100, x)).toBe(-400)
  })

  it('kan alltid settes tilbake til ordinær plass', () => {
    // Gruppen rundt er alt flyttet helt ut til venstre: elementets egen nedre grense er 0.
    expect(draggedOffset('x', { stored: 40, px: 40 }, -40, { min: 0, max: 2000 })).toBe(0)
  })
})
