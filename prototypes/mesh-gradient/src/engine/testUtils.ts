/**
 * Felles hjelpere for testene: tilfeldige, men gyldige gradienter.
 */

import { createRandom } from './math'
import { moveNode, setHandle } from './edit'
import { createMesh, type MeshGradient } from './model'

export function randomColorMesh(rows: number, cols: number, seed: number): MeshGradient {
  const random = createRandom(seed)
  return createMesh(rows, cols, () => ({ l: 0.2 + random() * 0.7, c: random() * 0.25, h: random() * 360 }))
}

/**
 * En gradient som er dratt i av en «bruker» som drar tilfeldige punkter og
 * håndtak tilfeldige steder, også langt utenfor flaten. Redigeringsreglene
 * skal holde den gyldig.
 */
export function randomlyEditedMesh(rows: number, cols: number, seed: number, edits = 12, withHandles = true): MeshGradient {
  const random = createRandom(seed * 31 + 5)
  let mesh = randomColorMesh(rows, cols, seed)
  for (let k = 0; k < edits; k++) {
    const index = Math.floor(random() * rows * cols)
    const target = { x: random() * 1.6 - 0.3, y: random() * 1.6 - 0.3 }
    mesh = !withHandles || random() < 0.7 ? moveNode(mesh, index, target) : setHandle(mesh, index, random() < 0.5 ? 'u' : 'v', { x: random() - 0.5, y: random() - 0.5 })
  }
  return mesh
}
