/**
 * Hvor mange ganger React tegner slider, talt i den ferdig bygde appen.
 *
 * React melder hver oppdatering til kroken utviklerverktøyet bruker, også i
 * produksjonsbygget. Her går vi gjennom det oppdateringen faktisk berørte, på
 * samme måte som utviklerverktøyet: en gren som er uendret siden sist, er
 * hoppet over, og en komponent har tegnet når React har merket den med
 * `PerformedWork`. En slide regnes som tegnet når den selv eller en komponent
 * i den har tegnet.
 *
 * Appen vet ingenting om dette, så det samme kan måles i en hvilken som helst
 * versjon av den.
 */

import type { Page } from '@playwright/test'

export interface Draws {
  /** Oppdateringer av siden (React «commits»). */
  commits: number
  /** Komponenter som tegnet, i og utenfor slidene. */
  components: number
  /** Slider tegnet i editoren utenom filmstripen: scenen og eksemplene i bunnflaten. */
  stage: number
  /** Slider tegnet i filmstripen. */
  filmstrip: number
  /** Slider tegnet i presentasjonsmodus. */
  present: number
}

interface Fiber {
  tag: number
  flags: number
  child: Fiber | null
  sibling: Fiber | null
  alternate: Fiber | null
  memoizedProps: { className?: unknown } | null
  stateNode: unknown
}

type Counting = { slideDraws: Draws }

/** Legg telleren inn før appen lastes. */
export async function installDrawCounter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const FUNCTION = 0, CLASS = 1, HOST = 5, FORWARD_REF = 11, MEMO = 14, SIMPLE_MEMO = 15
    const COMPONENTS = new Set([FUNCTION, CLASS, FORWARD_REF, MEMO, SIMPLE_MEMO])
    const PERFORMED_WORK = 1
    const total = { commits: 0, components: 0, stage: 0, filmstrip: 0, present: 0 }
    ;(window as unknown as Counting).slideDraws = total

    const placeOf = (element: Element): 'filmstrip' | 'present' | 'stage' =>
      element.closest('[data-testid="filmstrip"]') ? 'filmstrip' : element.closest('[data-testid="present-view"]') ? 'present' : 'stage'
    const isSlide = (fiber: Fiber): boolean =>
      fiber.tag === HOST && typeof fiber.memoizedProps?.className === 'string' && fiber.memoizedProps.className.split(' ').includes('slide')

    const visit = (fiber: Fiber, before: Fiber | null, slide: Element | null, drawn: Set<Element>): void => {
      const own = isSlide(fiber) ? (fiber.stateNode as Element) : slide
      const changed = before === null || fiber.memoizedProps !== before.memoizedProps
      const performed = COMPONENTS.has(fiber.tag) && (before === null || (fiber.flags & PERFORMED_WORK) !== 0)
      if (performed) total.components += 1
      if (own && (performed || (own !== slide && changed))) drawn.add(own)
      if (before !== null && fiber.child === before.child) return
      for (let child = fiber.child; child; child = child.sibling) visit(child, child.alternate, own, drawn)
    }

    ;(window as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown }).__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true,
      renderers: new Map(),
      inject: () => 1,
      onCommitFiberUnmount: () => undefined,
      onPostCommitFiberRoot: () => undefined,
      onCommitFiberRoot: (_renderer: number, root: { current: Fiber }) => {
        total.commits += 1
        const drawn = new Set<Element>()
        visit(root.current, root.current.alternate, null, drawn)
        for (const element of drawn) total[placeOf(element)] += 1
      },
    }
  })
}

export async function readDraws(page: Page): Promise<Draws> {
  return page.evaluate(() => ({ ...(window as unknown as Counting).slideDraws }))
}
