/**
 * Gjennomsiktige og uskarpe kort (§ 14.3), etappe 1: at slidens bakgrunn er
 * synlig for et filterlag i hvert kort, overalt der appen tegner kort.
 *
 * `backdrop-filter` ser bare det som er tegnet bak elementet innenfor nærmeste
 * «backdrop root». Får en forfader opasitet, filter, maske, klipp eller
 * blandingsmodus, ser kortene bare det forfaderen selv har tegnet, og
 * uskarpheten blir borte uten at noe feiler. Denne testen fanger det i
 * editoren, filmstripen, temaforhåndsvisningen og presentasjonsmodus – også
 * for kort dypt i sonetreet.
 */

import { expect, test, type Page } from './fixtures'
import { chooseFromToolbarMenu, nestedContentDeck, stage, watchForErrors } from './helpers'

/** Forfedrene til kortflatene (og flatene selv) som ville skjult slidens bakgrunn for et filter. */
async function backdropRoots(page: Page): Promise<{ surfaces: number; roots: string[] }> {
  return page.evaluate(() => {
    const surfaces = [...document.querySelectorAll<HTMLElement>('.zone-content--card, .card-header, .card-body')]
    const roots = new Set<string>()
    for (const surface of surfaces) {
      for (let node: HTMLElement | null = surface; node && node !== document.documentElement; node = node.parentElement) {
        const s = getComputedStyle(node)
        const reasons = [
          Number(s.opacity) < 1 && 'opacity',
          s.filter !== 'none' && 'filter',
          s.backdropFilter && s.backdropFilter !== 'none' && 'backdrop-filter',
          s.maskImage && s.maskImage !== 'none' && 'mask',
          s.clipPath !== 'none' && 'clip-path',
          s.mixBlendMode !== 'normal' && 'mix-blend-mode',
          /opacity|filter|mask|clip-path/.test(s.willChange) && 'will-change',
        ].filter(Boolean)
        if (reasons.length) roots.add(`${node.tagName.toLowerCase()}.${[...node.classList].join('.')}: ${reasons.join(', ')}`)
      }
    }
    return { surfaces: surfaces.length, roots: [...roots] }
  })
}

test.describe('kortflater og slidens bakgrunn', () => {
  test('ingen forfader skjuler bakgrunnen for et kort, verken i editoren, filmstripen, temaet eller presentasjonen', { tag: '@pr' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await nestedContentDeck(page, 'Gjennomsiktige kort')
    await expect(stage(page).locator('.zone-content--card')).toHaveCount(2)

    const editor = await backdropRoots(page)
    expect(editor.surfaces).toBeGreaterThanOrEqual(6)
    expect(editor.roots, 'editoren og filmstripen').toEqual([])

    await chooseFromToolbarMenu(page, 'presentation', 'open-theme')
    await expect(page.getByTestId('theme-preview')).toBeVisible()
    const theme = await backdropRoots(page)
    expect(theme.roots, 'temaforhåndsvisningen').toEqual([])
    await page.getByTestId('theme-modal').getByRole('button', { name: 'Ferdig' }).click()

    await page.getByTestId('present').click()
    await expect(page.getByTestId('present-view')).toBeVisible()
    const present = await backdropRoots(page)
    expect(present.roots, 'presentasjonsmodus').toEqual([])
    expect(watcher.errors).toEqual([])
  })
})
