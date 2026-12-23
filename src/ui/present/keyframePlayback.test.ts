import { describe, expect, it } from 'vitest'
import { createTitledCard } from '../../domain/content'
import type { Keyframe, KeyframeEntry } from '../../domain/keyframes/types'
import { createLeaf } from '../../domain/layout'
import { authoredPage, type DeckPage } from '../../domain/pages'
import { createSection, createSlide } from '../../domain/presentation'
import { canGoNext, nextDeadline, playback, playEntry, playingPlan, startPlayback, type Playback, type SlideStarts } from './keyframePlayback'
import type { NavigationCommand } from './presentationCursor'

const CLICK: KeyframeEntry = {}
const auto = (waitMs = 0, durationMs = 300): KeyframeEntry => ({ start: 'auto', waitMs, durationMs })

/**
 * En side der hvert nøkkelbilde endrer kortets opasitet, så hver overgang har
 * en varighet. Listen er overgangene inn til nøkkelbilde 2, 3, …
 */
function pageOf(...entries: KeyframeEntry[]): DeckPage {
  const card = createTitledCard('Kort')
  const keyframes: Keyframe[] = [{}, ...entries].map((entry, i) => ({
    id: `kf-${i}`,
    entry,
    elements: i % 2 === 0 ? { [card.id]: { opacity: 0 } } : {},
  }))
  return authoredPage({ ...createSlide({ root: createLeaf(card) }), keyframes })
}

const plainPage = (): DeckPage => authoredPage(createSection({ title: 'Del' }))

/** En avspiller på en klokke testen styrer. */
class Player {
  now = 1000
  state: Playback
  constructor(
    readonly pages: readonly DeckPage[],
    start = { page: 0, step: 0 },
    readonly reducedMotion = false,
    readonly starts: SlideStarts = new Map(),
  ) {
    this.state = startPlayback(start, pages, this.now, null, starts)
  }
  /** Side, nøkkelbilde, fase og om videreføringen er stanset, i kort form. */
  get at(): string {
    const { cursor, phase, held } = this.state
    return `${cursor.page}.${cursor.step} ${phase.kind}${held ? ' held' : ''}`
  }
  press(command: NavigationCommand): string {
    this.state = playback(this.state, { kind: 'command', command, now: this.now, reducedMotion: this.reducedMotion }, this.pages, this.starts)
    return this.at
  }
  /** Slideovergangen melder fra. */
  settle(motion = this.state.motion, skippedMs?: number): string {
    this.state = playback(this.state, { kind: 'page-settled', motion, now: this.now, skippedMs }, this.pages, this.starts)
    return this.at
  }
  /** En video eller miniapp på siden begynner eller er ferdig. */
  busy(busy: boolean): string {
    this.state = playback(this.state, { kind: 'busy', busy, now: this.now }, this.pages, this.starts)
    return this.at
  }
  /** La tiden gå, med én tidtaker om gangen, slik spilleren gjør. */
  wait(ms: number): string {
    const end = this.now + ms
    for (let deadline = nextDeadline(this.state); deadline !== null && deadline <= end; deadline = nextDeadline(this.state)) {
      this.now = deadline
      this.state = playback(this.state, { kind: 'clock', deadline, now: deadline, reducedMotion: this.reducedMotion }, this.pages, this.starts)
    }
    this.now = end
    return this.at
  }
}

describe('neste og forrige', () => {
  it('spiller overgangen til neste nøkkelbilde og blir stående til et nytt trykk', () => {
    const p = new Player([pageOf(CLICK, CLICK)])
    expect(p.at).toBe('0.0 rest')
    expect(p.press('next')).toBe('0.1 moving')
    expect(p.wait(299)).toBe('0.1 moving')
    expect(p.wait(1)).toBe('0.1 rest')
    expect(p.wait(100_000)).toBe('0.1 rest')
    expect(p.press('next')).toBe('0.2 moving')
  })

  it('fullfører en pågående overgang ved første trykk, og går videre ved det neste', () => {
    const p = new Player([pageOf(CLICK, CLICK)])
    p.press('next')
    p.wait(50)
    expect(p.press('next')).toBe('0.1 rest')
    expect(playingPlan(p.state, p.pages)).toBeNull()
    expect(p.press('next')).toBe('0.2 moving')
  })

  it('går til neste slide etter siste nøkkelbilde, og tilbake til dens siste', () => {
    const p = new Player([pageOf(CLICK), pageOf(CLICK)], { page: 0, step: 1 })
    expect(p.press('next')).toBe('1.0 moving')
    expect(p.settle()).toBe('1.0 rest')
    expect(p.press('prev')).toBe('0.1 moving held')
    expect(p.settle()).toBe('0.1 rest held')
  })

  it('går bakover midt i en overgang, og spiller den tilbake', () => {
    const p = new Player([pageOf(CLICK, { durationMs: 2000 })], { page: 0, step: 1 })
    p.press('next')
    p.wait(700)
    expect(p.press('prev')).toBe('0.1 moving held')
    // 2000 ms fremover er høyst 300 ms tilbake.
    expect(nextDeadline(p.state)).toBe(p.now + 300)
    expect(p.wait(300)).toBe('0.1 rest held')
  })

  it('gjør ingenting i endene av dekket', () => {
    const p = new Player([plainPage()])
    const before = p.state
    p.press('next')
    expect(p.state).toBe(before)
    expect(p.press('prev')).toBe('0.0 rest held')
  })
})

describe('automatisk videreføring', () => {
  it('regner ventetiden fra den siste animasjonen i overgangen før er ferdig', () => {
    const p = new Player([pageOf({ durationMs: 500 }, auto(1000, 200))])
    p.press('next')
    expect(p.wait(500)).toBe('0.1 waiting')
    expect(p.wait(999)).toBe('0.1 waiting')
    expect(p.wait(1)).toBe('0.2 moving')
    expect(p.wait(200)).toBe('0.2 rest')
  })

  it('går rett videre uten ventetid, og aldri av seg selv til neste slide', () => {
    const p = new Player([pageOf(auto(), auto(), auto()), plainPage()])
    expect(p.at).toBe('0.0 waiting')
    expect(p.wait(0)).toBe('0.1 moving')
    expect(p.wait(300)).toBe('0.2 moving')
    expect(p.wait(300)).toBe('0.3 moving')
    expect(p.wait(100_000)).toBe('0.3 rest')
  })

  it('tar også momentane nøkkelbilder', () => {
    const p = new Player([pageOf(auto(100, 0), auto(100, 0))])
    expect(p.wait(100)).toBe('0.1 waiting')
    expect(p.wait(100)).toBe('0.2 rest')
  })

  it('går videre med en gang ved et trykk i ventetiden', () => {
    const p = new Player([pageOf(auto(5000))])
    expect(p.press('next')).toBe('0.1 moving')
  })

  it('stanses av forrige til foredragsholderen går fremover igjen', () => {
    const p = new Player([pageOf(auto(100), auto(100), auto(100))])
    p.wait(100 + 300 + 100 + 300)
    expect(p.at).toBe('0.2 waiting')
    expect(p.press('prev')).toBe('0.1 moving held')
    expect(p.wait(100_000)).toBe('0.1 rest held')
    expect(p.press('next')).toBe('0.2 moving')
    expect(p.wait(300)).toBe('0.2 waiting')
    expect(p.wait(100)).toBe('0.3 moving')
  })

  it('stanses av forrige også i det aller første nøkkelbildet', () => {
    const p = new Player([pageOf(auto(100))])
    expect(p.press('prev')).toBe('0.0 rest held')
    expect(p.wait(100_000)).toBe('0.0 rest held')
  })
})

describe('mellom slides', () => {
  it('begynner ventetiden først når slideovergangen er ferdig', () => {
    const p = new Player([plainPage(), pageOf(auto(200))])
    expect(p.press('next')).toBe('1.0 moving')
    expect(nextDeadline(p.state)).toBeNull()
    expect(p.wait(5000)).toBe('1.0 moving')
    expect(p.settle()).toBe('1.0 waiting')
    expect(p.wait(199)).toBe('1.0 waiting')
    expect(p.wait(1)).toBe('1.1 moving')
  })

  it('avslutter slideovergangen og går videre ved et trykk', () => {
    const p = new Player([plainPage(), pageOf(CLICK), plainPage()])
    p.press('next')
    expect(p.press('next')).toBe('1.1 moving')
    expect(playingPlan(p.state, p.pages)?.totalMs).toBe(300)
  })

  it('kommer inn bakfra i siste nøkkelbilde, uten animasjon og uten videreføring', () => {
    const p = new Player([pageOf(auto(), auto()), plainPage()], { page: 1, step: 0 })
    expect(p.press('prev')).toBe('0.2 moving held')
    expect(playingPlan(p.state, p.pages)).toBeNull()
    expect(p.settle()).toBe('0.2 rest held')
  })
})

describe('direkte hopp', () => {
  const pages = [pageOf(auto(100), CLICK), pageOf(CLICK, auto(100), auto(100))]

  it('viser et bestemt nøkkelbilde uten animasjon, og blir stående', () => {
    const p = new Player(pages)
    expect(p.press({ goto: 1, step: 2 })).toBe('1.2 rest held')
    // Også når målet er nabonøkkelbildet på samme slide.
    expect(p.press({ goto: 1, step: 1 })).toBe('1.1 rest held')
    expect(playingPlan(p.state, pages)).toBeNull()
    expect(p.wait(100_000)).toBe('1.1 rest held')
  })

  it('viser alt med End, og blir stående', () => {
    expect(new Player(pages).press('last')).toBe('1.3 rest held')
  })

  it('begynner på nytt med Home og et hopp til en slide', () => {
    const p = new Player(pages)
    p.press('last')
    expect(p.press('first')).toBe('0.0 waiting')
    expect(p.wait(100)).toBe('0.1 moving')
    expect(p.press({ goto: 0 })).toBe('0.0 waiting')
    p.press('prev')
    expect(p.at).toBe('0.0 rest held')
    expect(p.press('first')).toBe('0.0 waiting')
  })
})

describe('foreldede hendelser', () => {
  it('ignorerer en tidtaker og en slideovergang fra en tilstand som er forlatt', () => {
    const p = new Player([plainPage(), pageOf(auto(100)), pageOf(auto(100))])
    p.press('next')
    const oldMotion = p.state.motion
    p.settle()
    const oldDeadline = nextDeadline(p.state)!
    p.now += 10
    p.press('last')
    p.press({ goto: 2 })
    const state = p.state
    p.settle(oldMotion)
    expect(p.state).toBe(state)
    expect(playback(state, { kind: 'clock', deadline: oldDeadline, now: oldDeadline }, p.pages)).toBe(state)
  })

  it('tåler at tidtakeren går av litt for tidlig eller mye for sent, uten å hoppe over noe', () => {
    const pages = [pageOf(auto(100), auto(100))]
    const start = startPlayback({ page: 0, step: 0 }, pages, 0)
    expect(playback(start, { kind: 'clock', deadline: 100, now: 99.4 }, pages).cursor.step).toBe(1)
    const late = playback(start, { kind: 'clock', deadline: 100, now: 60_000 }, pages)
    expect(late.cursor.step).toBe(1)
    expect(nextDeadline(late)).toBe(60_300)
  })

  it('tåler at nøkkelbildene forsvinner under avspillingen', () => {
    const p = new Player([pageOf(auto(100), auto(100))])
    p.wait(100)
    const without = [plainPage()]
    const after = playback(p.state, { kind: 'clock', deadline: nextDeadline(p.state)!, now: p.now }, without)
    expect([after.cursor, after.phase]).toEqual([{ page: 0, step: 0 }, { kind: 'rest' }])
  })
})

describe('redusert bevegelse', () => {
  it('viser målet straks, og legger overgangens tid til ventetiden', () => {
    const p = new Player([pageOf({ durationMs: 2000 }, auto(500, 300), CLICK)], undefined, true)
    expect(p.press('next')).toBe('0.1 waiting')
    expect(playingPlan(p.state, p.pages)).toBeNull()
    expect(p.wait(2499)).toBe('0.1 waiting')
    expect(p.wait(1)).toBe('0.2 rest')
  })

  it('lar hvert trykk gå videre', () => {
    const p = new Player([pageOf(auto(500), CLICK)], undefined, true)
    expect(p.press('next')).toBe('0.1 rest')
    expect(p.press('next')).toBe('0.2 rest')
    expect(p.press('prev')).toBe('0.1 rest held')
  })
})

describe('forhåndsvisning i editoren', () => {
  const pages = [pageOf(auto(100), auto(100), auto(100))]

  it('«Spill herfra» viser nøkkelbildet uten animasjon og fortsetter som normalt', () => {
    const p = new Player(pages, { page: 0, step: 1 })
    expect(p.at).toBe('0.1 waiting')
    expect(p.wait(100)).toBe('0.2 moving')
  })

  it('«Vis overgang» spiller bare overgangen inn og blir stående', () => {
    const p = new Player(pages)
    p.state = playEntry({ page: 0, step: 2 }, pages, p.now)
    expect(p.at).toBe('0.2 moving held')
    expect(playingPlan(p.state, pages)?.tracks.map((t) => [t.property, t.from, t.to])).toEqual([['opacity', 1, 0]])
    expect(p.wait(100_000)).toBe('0.2 rest held')
    p.state = playEntry({ page: 0, step: 0 }, pages, p.now)
    expect(p.at).toBe('0.0 rest held')
  })

  it('spiller hele sekvensen uten trykk når klikk får en ventetid', () => {
    const mixed = [pageOf(CLICK, auto(100), CLICK)]
    const p = new Player(mixed)
    p.state = startPlayback({ page: 0, step: 0 }, mixed, p.now, 1000)
    expect(p.wait(1000)).toBe('0.1 moving')
    expect(p.wait(300 + 100)).toBe('0.2 moving')
    expect(p.wait(300 + 1000)).toBe('0.3 moving')
    expect(p.wait(100_000)).toBe('0.3 rest')
  })
})

describe('vilkårlige trykk', () => {
  it('ender alltid i en gyldig tilstand, og faller til ro når ingen gjør noe', () => {
    const pages = [plainPage(), pageOf(auto(), CLICK, auto(50)), plainPage(), pageOf(CLICK, auto(0, 0), auto(200, 900))]
    const last = [0, 3, 0, 3]
    const commands: NavigationCommand[] = ['next', 'next', 'next', 'prev', 'first', 'last', { goto: 1 }, { goto: 3, step: 1 }]
    let seed = 11
    const random = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return Math.floor((seed / 2147483648) * n)
    }
    const p = new Player(pages)
    for (let i = 0; i < 3000; i += 1) {
      const action = random(4)
      if (action === 0) p.wait(random(700))
      else if (action === 1) p.settle()
      else p.press(commands[random(commands.length)])
      const { cursor, phase, held } = p.state
      expect(cursor.step).toBeGreaterThanOrEqual(0)
      expect(cursor.step).toBeLessThanOrEqual(last[cursor.page])
      if (held) expect(phase.kind).not.toBe('waiting')
      if (phase.kind !== 'rest') expect(phase.until).toBeGreaterThanOrEqual(p.now)
      // Knappen er på akkurat når et trykk på den gjør noe.
      const pressed = playback(p.state, { kind: 'command', command: 'next', now: p.now }, pages)
      expect(canGoNext(p.state, pages)).toBe(pressed !== p.state)
    }
    p.settle()
    const { page } = p.state.cursor
    p.wait(1_000_000)
    expect(p.state.phase.kind).toBe('rest')
    expect(p.state.cursor.page).toBe(page)
  })
})

describe('slides som begynner av seg selv', () => {
  /** Alle sidene unntatt den første begynner av seg selv, `waitMs` etter at den før er ferdig. */
  const automatic = (pages: readonly DeckPage[], waitMs: number): Player =>
    new Player(pages, undefined, false, new Map(pages.slice(1).map(({ id }) => [id, waitMs])))

  it('går gjennom hele dekket uten et trykk, og stopper på siste side', () => {
    const player = automatic([plainPage(), pageOf(auto(100, 300)), plainPage()], 2000)
    expect(player.at).toBe('0.0 waiting')
    expect(player.wait(1999)).toBe('0.0 waiting')
    expect(player.wait(1)).toBe('1.0 moving')
    // Slideovergangen er scenens: ventetiden begynner når den melder seg ferdig.
    expect(player.wait(5000)).toBe('1.0 moving')
    expect(player.settle()).toBe('1.0 waiting')
    expect(player.wait(100)).toBe('1.1 moving')
    // 2000 ms fra bevegelsen er ferdig, ikke fra den begynte.
    expect(player.wait(300 + 1999)).toBe('1.1 waiting')
    expect(player.wait(1)).toBe('2.0 moving')
    expect(player.settle()).toBe('2.0 rest')
    expect(player.wait(600_000)).toBe('2.0 rest')
  })

  it('holder rytmen når slideovergangen er utelatt', () => {
    const player = automatic([plainPage(), plainPage(), plainPage()], 3000)
    player.wait(3000)
    expect(player.settle(undefined, 1000)).toBe('1.0 waiting')
    expect(player.wait(3999)).toBe('1.0 waiting')
    expect(player.wait(1)).toBe('2.0 moving')
  })

  it('venter på et nøkkelbilde som starter ved klikk, og går så videre', () => {
    const player = automatic([pageOf(CLICK), plainPage()], 500)
    expect(player.at).toBe('0.0 rest')
    expect(player.wait(60_000)).toBe('0.0 rest')
    expect(player.press('next')).toBe('0.1 moving')
    expect(player.wait(300 + 500)).toBe('1.0 moving')
  })

  it('går bare til siden som er valgt automatisk', () => {
    const pages = [plainPage(), plainPage(), plainPage()]
    const player = new Player(pages, undefined, false, new Map([[pages[2].id, 0]]))
    expect(player.at).toBe('0.0 rest')
    player.press('next')
    expect(player.settle()).toBe('1.0 waiting')
    expect(player.wait(0)).toBe('2.0 moving')
  })

  it('stanser når foredragsholderen går bakover, og fortsetter når hen går fremover', () => {
    const player = automatic([plainPage(), plainPage(), plainPage()], 1000)
    player.wait(1000)
    player.settle()
    expect(player.press('prev')).toBe('0.0 moving held')
    expect(player.settle()).toBe('0.0 rest held')
    expect(player.wait(60_000)).toBe('0.0 rest held')
    expect(player.press('next')).toBe('1.0 moving')
    expect(player.settle()).toBe('1.0 waiting')
  })

  it('et trykk fremover under ventetiden går straks, uten at tidtakeren går av etterpå', () => {
    const player = automatic([plainPage(), plainPage(), plainPage()], 1000)
    player.wait(400)
    expect(player.press('next')).toBe('1.0 moving')
    player.settle()
    expect(player.wait(999)).toBe('1.0 waiting')
  })

  it('lar en video eller miniapp bli ferdig, og begynner ventetiden først da', () => {
    const player = automatic([plainPage(), plainPage()], 1000)
    player.wait(900)
    expect(player.busy(true)).toBe('0.0 rest')
    expect(player.wait(60_000)).toBe('0.0 rest')
    expect(player.busy(false)).toBe('0.0 waiting')
    expect(player.wait(999)).toBe('0.0 waiting')
    expect(player.wait(1)).toBe('1.0 moving')
  })

  it('lar nøkkelbildene gå sin gang mens en video spiller, men ikke neste side', () => {
    const player = automatic([pageOf(auto(200, 300)), plainPage()], 0)
    player.wait(100)
    expect(player.busy(true)).toBe('0.0 waiting')
    expect(player.wait(100)).toBe('0.1 moving')
    expect(player.wait(60_000)).toBe('0.1 rest')
    expect(player.busy(false)).toBe('0.1 waiting')
    expect(player.wait(0)).toBe('1.0 moving')
  })
})
