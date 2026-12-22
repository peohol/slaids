import { describe, expect, it } from 'vitest'
import { draggedOffset, isDrag } from './dragOffset'

describe('trykk eller drag', () => {
  it('skiller ved fire skjermpiksler, uansett retning', () => {
    expect(isDrag({ x: 10, y: 10 }, { x: 13, y: 12 })).toBe(false) // 3,6 px
    expect(isDrag({ x: 10, y: 10 }, { x: 7, y: 7 })).toBe(true) // 4,2 px
    expect(isDrag({ x: 10, y: 10 }, { x: 10, y: 14 })).toBe(true)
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

  it('lar aldri avrundingen etterlate en brøkdel av en piksel på sliden', () => {
    expect(draggedOffset('x', { stored: 0, px: 0 }, -812.3, { min: -812.3, max: 900 })).toBe('left')
    expect(draggedOffset('x', { stored: 0, px: 0 }, -812.55, { min: -812.6, max: 900 })).toBe('left')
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
