import { describe, expect, it } from 'vitest'
import { authoredPage, type DeckPage } from '../../domain/pages'
import { createSection, createSlide } from '../../domain/presentation'
import {
  canAdvance,
  canRetreat,
  clampCursor,
  cursorAt,
  navigate,
  pageStepCount,
  type NavigationCommand,
  type PresentationCursor,
} from './presentationCursor'

/** En side med `steps` eldre trinn, som leses som nøkkelbilder; `null` er en inndeling uten. */
function pageWith(steps: number | null): DeckPage {
  if (steps === null) return authoredPage(createSection({ title: 'Del' }))
  const slide = createSlide()
  if (steps === 0) return authoredPage(slide)
  return authoredPage({
    ...slide,
    presentationSteps: {
      steps: Array.from({ length: steps }, (_, i) => ({
        id: `st-${i}`,
        actions: [{ kind: 'clear-highlight' as const }],
      })),
    },
  })
}

function deckOf(counts: ReadonlyArray<number | null>): DeckPage[] {
  return counts.map(pageWith)
}

/** Alle tilstander i dekket, i rekkefølgen fremover besøker dem. */
function everyState(pages: readonly DeckPage[]): Array<[number, number]> {
  return pages.flatMap((page, index) =>
    Array.from({ length: pageStepCount(page) + 1 }, (_, step) => [index, step] as [number, number]),
  )
}

const DECKS: ReadonlyArray<ReadonlyArray<number | null>> = [
  [null],
  [null, 3],
  [null, 2, 0, 1],
  [null, 2, null, 4, 1],
  [null, 0, 0],
]

describe('fremover og bakover gjennom sider og trinn', () => {
  it('besøker hver tilstand nøyaktig én gang fremover, og stopper på slutten', () => {
    for (const pages of DECKS.map(deckOf)) {
      let cursor = cursorAt(0, pages)
      const seen: Array<[number, number]> = [[cursor.page, cursor.step]]
      while (canAdvance(cursor, pages)) {
        const { cursor: next, motion } = navigate(cursor, 'next', pages)
        if (next.page === cursor.page)
          expect(motion).toEqual({ kind: 'step', page: cursor.page, from: cursor.step, to: cursor.step + 1 })
        else
          expect(motion).toEqual({ kind: 'page', from: cursor.page, to: cursor.page + 1, direction: 1, adjacent: true })
        expect(next.page !== cursor.page ? next.step : 0).toBe(0)
        cursor = next
        seen.push([cursor.page, cursor.step])
      }
      expect(seen).toEqual(everyState(pages))
      expect(navigate(cursor, 'next', pages)).toEqual({ cursor, motion: { kind: 'none' } })
    }
  })

  it('går nøyaktig samme vei tilbake, og kommer til forrige side i dens siste trinn', () => {
    for (const pages of DECKS.map(deckOf)) {
      let cursor = navigate(cursorAt(0, pages), 'last', pages).cursor
      const seen: Array<[number, number]> = [[cursor.page, cursor.step]]
      while (canRetreat(cursor, pages)) {
        const { cursor: next, motion } = navigate(cursor, 'prev', pages)
        if (next.page !== cursor.page) {
          expect(motion).toEqual({ kind: 'page', from: cursor.page, to: next.page, direction: -1, adjacent: true })
          expect(next.step).toBe(pageStepCount(pages[next.page]))
        }
        cursor = next
        seen.push([cursor.page, cursor.step])
      }
      expect(seen).toEqual([...everyState(pages)].reverse())
      expect(navigate(cursor, 'prev', pages).motion).toEqual({ kind: 'none' })
    }
  })

  it('opphever et skritt fremover med et skritt bakover, uansett hvor man står', () => {
    for (const pages of DECKS.map(deckOf)) {
      for (const [page, step] of everyState(pages)) {
        const at: PresentationCursor = { page, step }
        if (!canAdvance(at, pages)) continue
        expect(navigate(navigate(at, 'next', pages).cursor, 'prev', pages).cursor).toEqual(at)
      }
    }
  })
})

describe('direkte navigasjon', () => {
  const pages = deckOf([null, 2, 3, 0, 2])
  const middle: PresentationCursor = { page: 2, step: 2 }

  it('Home og hopp gir utgangstilstanden; End gir siste side i siste trinn – alltid uten overgang', () => {
    expect(navigate(middle, 'first', pages)).toEqual({
      cursor: { page: 0, step: 0 },
      motion: { kind: 'page', from: 2, to: 0, direction: -1, adjacent: false },
    })
    expect(navigate(middle, 'last', pages).cursor).toEqual({ page: 4, step: 2 })
    expect(navigate(middle, { goto: 1 }, pages)).toEqual({
      cursor: { page: 1, step: 0 },
      motion: { kind: 'page', from: 2, to: 1, direction: -1, adjacent: false },
    })
    // Også når målet er nabosiden: Home fra side 2, End fra nest siste side.
    expect(navigate({ page: 1, step: 0 }, 'first', pages).motion).toEqual({
      kind: 'page',
      from: 1,
      to: 0,
      direction: -1,
      adjacent: false,
    })
    expect(navigate({ page: 3, step: 0 }, 'last', pages).motion).toEqual({
      kind: 'page',
      from: 3,
      to: 4,
      direction: 1,
      adjacent: false,
    })
    expect(navigate({ page: 3, step: 0 }, { goto: 4 }, pages).motion).toMatchObject({ adjacent: false })
    // Samme side midt i trinnene: tilbake til utgangstilstanden.
    expect(navigate(middle, { goto: 2 }, pages)).toEqual({
      cursor: { page: 2, step: 0 },
      motion: { kind: 'step', page: 2, from: 2, to: 0 },
    })
  })

  it('hopper til et bestemt nøkkelbilde på en side, uten overgang', () => {
    expect(navigate(middle, { goto: 4, step: 1 }, pages)).toEqual({
      cursor: { page: 4, step: 1 },
      motion: { kind: 'page', from: 2, to: 4, direction: 1, adjacent: false },
    })
    expect(navigate(middle, { goto: 1, step: 9 }, pages).cursor).toEqual({ page: 1, step: 2 })
  })

  it('holder et hopp innenfor dekket', () => {
    const start = cursorAt(0, pages)
    expect(navigate(start, { goto: 99 }, pages).cursor).toEqual({ page: 4, step: 0 })
    expect(navigate(start, { goto: -4 }, pages)).toEqual({ cursor: start, motion: { kind: 'none' } })
    expect(cursorAt(Number.NaN, pages)).toEqual({ page: 0, step: 0 })
  })
})

describe('raske og vilkårlige kommandoer', () => {
  it('gir alltid en gyldig markør og en bevegelse som stemmer med den, uansett rekkefølge', () => {
    const pages = deckOf([null, 1, 0, 3, null, 2, 0])
    const commands: NavigationCommand[] = ['next', 'prev', 'first', 'last', { goto: 3 }, 'next', 'next', 'prev']
    let seed = 7
    let cursor = cursorAt(0, pages)
    for (let i = 0; i < 3000; i += 1) {
      seed = (seed * 1103515245 + 12345) % 2147483648
      const { cursor: next, motion } = navigate(cursor, commands[seed % commands.length], pages)
      expect(next.page).toBeGreaterThanOrEqual(0)
      expect(next.page).toBeLessThan(pages.length)
      expect(next.step).toBeGreaterThanOrEqual(0)
      expect(next.step).toBeLessThanOrEqual(pageStepCount(pages[next.page]))
      if (motion.kind === 'none') expect(next).toEqual(cursor)
      if (motion.kind === 'step')
        expect([motion.page, motion.from, motion.to]).toEqual([cursor.page, cursor.step, next.step])
      if (motion.kind === 'page') expect([motion.from, motion.to]).toEqual([cursor.page, next.page])
      cursor = next
    }
  })
})

describe('når dekket endrer seg under publikum', () => {
  it('flytter en markør forbi slutten inn i dekket, og et trinn som er borte til sidens siste', () => {
    expect(clampCursor({ page: 4, step: 3 }, deckOf([null, 2]))).toEqual({ page: 1, step: 2 })
    expect(clampCursor({ page: 1, step: 5 }, deckOf([null, 2, 0]))).toEqual({ page: 1, step: 2 })
  })

  it('gir en gyldig markør tilbake uendret, og regner neste kommando fra den gyldige', () => {
    const pages = deckOf([null, 2])
    const cursor: PresentationCursor = { page: 1, step: 1 }
    expect(clampCursor(cursor, pages)).toBe(cursor)
    expect(navigate({ page: 9, step: 9 }, 'prev', pages).cursor).toEqual({ page: 1, step: 1 })
  })

  it('teller nøkkelbildene etter det første, også på inndelinger, men aldri på avledede sider', () => {
    const steps = pageWith(2)
    expect(pageStepCount(steps)).toBe(2)
    const keyframes = [{ id: 'kf-1' }, { id: 'kf-2' }, { id: 'kf-3' }]
    expect(pageStepCount(authoredPage({ ...createSlide(), keyframes }))).toBe(2)
    expect(pageStepCount(authoredPage({ ...createSection({ title: 'Del' }), keyframes }))).toBe(2)
    expect(pageStepCount(authoredPage({ ...createSlide(), keyframes: [{ id: 'kf-1' }] }))).toBe(0)
    if (steps.kind !== 'authored-slide') throw new Error('forventet en forfattet slide')
    expect(pageStepCount({ kind: 'reference-slide', id: 'r', slide: steps.slide })).toBe(0)
    expect(pageStepCount({ kind: 'qr', id: 'qr', shareUrl: 'https://slaids.example/s/x' })).toBe(0)
    expect(pageStepCount(undefined)).toBe(0)
  })
})
