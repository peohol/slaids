/**
 * Om en animert mesh-gradient faktisk beveger seg på skjermen: de synlige
 * pikslene i et område, slik nettleseren viser dem. Delt av
 * `mesh-animation.spec.ts` og `pill-effects.spec.ts`.
 */

import { expect, type Locator, type Page } from './fixtures'
import { decodePng } from './png'

/** De synlige pikslene i et område av siden (16 × 16 prøver), slik de faktisk vises. */
export async function visible(page: Page, area: { x: number; y: number; width: number; height: number }): Promise<number[]> {
  const image = decodePng(await page.screenshot({ clip: area, animations: 'allow' }))
  const samples: number[] = []
  for (let j = 0; j < 16; j++) {
    for (let i = 0; i < 16; i++) {
      const [r, g, b] = image.at(Math.floor(((i + 0.5) * image.width) / 16), Math.floor(((j + 0.5) * image.height) / 16))
      samples.push(r, g, b)
    }
  }
  return samples
}

/** Et område av elementet på skjermen, som andeler av boksen. */
export async function areaOf(target: Locator, part = { x: 0, y: 0, width: 1, height: 1 }) {
  const box = (await target.boundingBox())!
  return { x: box.x + part.x * box.width, y: box.y + part.y * box.height, width: part.width * box.width, height: part.height * box.height }
}

export const difference = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length

/** Det som vises, beveger seg: de synlige pikslene endrer seg merkbart. */
export async function expectMoving(page: Page, target: Locator): Promise<void> {
  const area = await areaOf(target)
  const before = await visible(page, area)
  await expect.poll(async () => difference(before, await visible(page, area)), { timeout: 5_000 }).toBeGreaterThan(0.5)
}
