/*
 * Navnet tegnet etter regelen i G14: rette kanter, og bare ett hjørne rundet
 * på hver form. Samme oppsett som i `glyphs.mjs`: versalhøyde 1000, grunnlinje y = 0.
 */
import { hole, polygon, rect } from '../geometry/shapes.mjs'

const X_HEIGHT = 720

/** S-en er symbolet trukket sammen til én strek: rundet øverst til venstre og nederst til høyre. */
function s(width, height, stroke) {
  const gap = (height - 3 * stroke) / 2
  const inner = width - stroke
  const [top, bottom] = [-height, 0]
  const radius = stroke + gap / 2
  return polygon(
    [
      [0, top], [width, top], [width, top + stroke], [stroke, top + stroke],
      [stroke, top + stroke + gap], [width, top + stroke + gap], [width, bottom], [0, bottom],
      [0, bottom - stroke], [inner, bottom - stroke], [inner, bottom - stroke - gap], [0, bottom - stroke - gap],
    ],
    [radius, 0, 0, gap / 2, 0, 0, radius, 0, 0, gap / 2, 0, 0],
  )
}

function letters(stroke) {
  const bowl = 590
  const radius = 300
  const counter = hole(stroke, -X_HEIGHT + stroke, bowl - stroke, -stroke, [radius - stroke, 0, 0, 0])
  return {
    S: [670, s(670, 1000, stroke * 1.12)],
    s: [540, s(540, X_HEIGHT, stroke)],
    l: [stroke, rect(0, -1000, stroke, 0)],
    a: [bowl, rect(0, -X_HEIGHT, bowl, 0, [radius, 0, 0, 0]) + counter],
    i: [stroke, rect(0, -X_HEIGHT, stroke, 0) + rect(0, -1000, stroke, -1000 + stroke, [stroke / 2, 0, 0, 0])],
    d: [
      bowl,
      polygon(
        [[bowl - stroke, -1000], [bowl, -1000], [bowl, 0], [0, 0], [0, -X_HEIGHT], [bowl - stroke, -X_HEIGHT]],
        [0, 0, 0, 0, radius, 0],
      ) + counter,
    ],
  }
}

/** Tre vekter, som for skriftene. */
export const drawnOutlines = [130, 160, 190].map((stroke) => {
  const alphabet = letters(stroke)
  const space = 175 - stroke * 0.45
  const set = (word) => {
    let x = 0
    return [...word].map((character) => {
      const here = x
      x += alphabet[character][0] + space
      return Math.round(here)
    })
  }
  return {
    glyphs: Object.fromEntries(Object.entries(alphabet).map(([character, [, d]]) => [character, d])),
    words: { Slaids: set('Slaids'), slaids: set('slaids') },
  }
})
