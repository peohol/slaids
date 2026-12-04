/**
 * Logoens geometri (§ 15.2): hvor den står, hvor stor den kan bli, og at den
 * aldri ligger over tittel, innhold, overskrifter eller fremdriftsindikatoren.
 */

import { describe, expect, it } from 'vitest'
import {
  LOGO_MIN_HEIGHT,
  LOGO_MOVE_HYSTERESIS,
  LOGO_SLIDE_POSITIONS,
  PROGRESS_BAR_HEIGHT,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  type LogoSectionPlacement,
  type LogoSlidePosition,
} from './constants'
import { addSection, setSectionSubtitle, setSlideTitle } from './commands'
import { createUntitledCard } from './content'
import { computeSectionGeometry, computeSlideGeometry, minimumSizeFor, titlePlacementOf } from './geometry'
import {
  LOGO_HANDLES,
  LOGO_HANDLE_DIRECTION,
  deckLogoLayout,
  geometryForDeck,
  logoGroupPatch,
  logoGroupOf,
  logoHandlesFor,
  logoLimits,
  logoMoveTargets,
  logoRectAtHeight,
  logoRectOnPage,
  nearestLogoTarget,
  patchedLogo,
  resizedLogoHeight,
  sectionFloor,
  sectionLogoRect,
  slideLogoRect,
  themeAssetIds,
  withLogoPatch,
  type LogoHandle,
  type LogoPage,
} from './logo'
import { geometryForTheme, sectionGeometryForTheme } from './metrics'
import { createPresentation } from './presentation'
import { titleDoc } from './richdoc'
import { contentAt, sectionAt } from './testDecks'
import type { LayoutNode, Presentation, Rect, ThemeLogo } from './types'

const EPSILON = 1e-6

function unwrap<T>(result: { ok: boolean; value?: T; error?: unknown }): T {
  if (!result.ok || result.value === undefined) {
    throw new Error(`Forventet ok, fikk ${JSON.stringify(result.error)}`)
  }
  return result.value
}

function logo(overrides: Partial<ThemeLogo> = {}): ThemeLogo {
  return {
    assetId: 'a_logo',
    aspect: 2,
    sections: { visibility: 'all', placement: 'above', height: 160 },
    slides: { visible: true, position: 'top-right', height: 72, titleRow: false },
    ...overrides,
  }
}

function withLogo(presentation: Presentation, value: ThemeLogo): Presentation {
  return { ...presentation, theme: { ...presentation.theme, logo: value } }
}

/** Forside, en slide med tittel, en uten, og en inndeling til – med og uten underoverskrift. */
function deck(): Presentation {
  let presentation = createPresentation({ title: 'Logo' })
  presentation = unwrap(addSection(presentation, { title: 'Del to' }))
  presentation = unwrap(
    setSectionSubtitle(presentation, presentation.slides[0].id, titleDoc('Undertittel')),
  )
  return presentation
}

function deckWithUntitled(): Presentation {
  const base = deck()
  const titled = contentAt(base, 1)
  const untitled = { ...titled, id: 's_untitled', title: null }
  const [front, ...rest] = base.slides
  return { ...base, slides: [front, rest[0], untitled, ...rest.slice(1)] }
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width - EPSILON &&
    b.x < a.x + a.width - EPSILON &&
    a.y < b.y + b.height - EPSILON &&
    b.y < a.y + a.height - EPSILON
  )
}

function inside(rect: Rect, outer: Rect): boolean {
  return (
    rect.x >= outer.x - EPSILON &&
    rect.y >= outer.y - EPSILON &&
    rect.x + rect.width <= outer.x + outer.width + EPSILON &&
    rect.y + rect.height <= outer.y + outer.height + EPSILON
  )
}

describe('themeAssetIds', () => {
  it('er logoens fil, eller ingenting', () => {
    expect(themeAssetIds(createPresentation({ title: 'x' }).theme)).toEqual([])
    expect(themeAssetIds(withLogo(deck(), logo()).theme)).toEqual(['a_logo'])
  })
})

describe('logo på vanlige slides', () => {
  // Fra svært høye til svært brede logoer.
  const aspects = [0.1, 0.4, 1, 2, 6, 20]

  for (const position of LOGO_SLIDE_POSITIONS) {
    for (const aspect of aspects) {
      it(`${position}, forhold ${aspect}: innenfor sideflaten og aldri over tittel eller innhold`, () => {
        // Ønsket er hele sidens høyde: det som tegnes er det plassen tillater.
        const presentation = withLogo(
          deckWithUntitled(),
          logo({ aspect, slides: { visible: true, position, height: SLIDE_HEIGHT, titleRow: false } }),
        )
        const layout = deckLogoLayout(presentation)
        expect(layout?.slides).not.toBeNull()
        const options = geometryForDeck(presentation)
        const { inset } = geometryForTheme(presentation.theme)
        const page: Rect = {
          x: inset,
          y: inset,
          width: SLIDE_WIDTH - inset * 2,
          height: SLIDE_HEIGHT - inset * 2 - PROGRESS_BAR_HEIGHT,
        }

        for (const slide of presentation.slides) {
          if (slide.kind !== 'content') continue
          const rect = slideLogoRect(layout, titlePlacementOf(slide), options)!
          const geometry = computeSlideGeometry(slide, options)
          expect(rect.height).toBeGreaterThanOrEqual(LOGO_MIN_HEIGHT)
          expect(rect.width / rect.height).toBeCloseTo(aspect, 6)
          expect(inside(rect, page)).toBe(true)
          if (geometry.titleRect) expect(overlaps(rect, geometry.titleRect)).toBe(false)
          expect(overlaps(rect, geometry.mainRect)).toBe(false)
          // Hovedsonens tre holder fortsatt sitt harde minstemål.
          const minimum = minimumSizeFor(slide.root, options)
          expect(geometry.mainRect.width).toBeGreaterThanOrEqual(minimum.width - EPSILON)
          expect(geometry.mainRect.height).toBeGreaterThanOrEqual(minimum.height - EPSILON)
        }
      })
    }
  }

  it('tegner ønsket høyde når den får plass, og står i hjørnet den er satt i', () => {
    const presentation = withLogo(deck(), logo({ slides: { visible: true, position: 'top-left', height: 60, titleRow: false } }))
    const options = geometryForDeck(presentation)
    const { inset } = geometryForTheme(presentation.theme)
    const rect = slideLogoRect(deckLogoLayout(presentation), 'center', options)!
    expect(rect).toEqual({ x: inset, y: inset, width: 120, height: 60 })
    // Tittelen flyttes ned under logoen, med det vanlige gapet mellom.
    const geometry = computeSlideGeometry(contentAt(presentation, 1), options)
    expect(geometry.titleRect!.y).toBe(inset + 60 + options.gap!)
  })

  it('plasserer de tre øverste og de tre nederste langs kanten', () => {
    const at = (position: LogoSlidePosition) => {
      const presentation = withLogo(deck(), logo({ slides: { visible: true, position, height: 50, titleRow: false } }))
      return slideLogoRect(deckLogoLayout(presentation), 'center', geometryForDeck(presentation))!
    }
    expect(at('top').x).toBeCloseTo((SLIDE_WIDTH - 100) / 2)
    expect(at('top-right').x + 100).toBeCloseTo(SLIDE_WIDTH - geometryForTheme().inset)
    expect(at('bottom-left').y + 50).toBeCloseTo(
      SLIDE_HEIGHT - geometryForTheme().inset - PROGRESS_BAR_HEIGHT,
    )
    expect(at('bottom').y).toBe(at('bottom-right').y)
  })

  it('reserverer ingenting når logoen er slått av på slides', () => {
    const presentation = withLogo(deck(), logo({ slides: { visible: false, position: 'top', height: 72, titleRow: false } }))
    expect(deckLogoLayout(presentation)?.slides).toBeNull()
    expect(geometryForDeck(presentation).logo).toBeNull()
  })

  it('blir mindre når en slide trenger mer plass, og forsvinner under minstemålet', () => {
    const base = withLogo(
      deck(),
      logo({ aspect: 4, slides: { visible: true, position: 'left', height: SLIDE_HEIGHT, titleRow: false } }),
    )
    const before = logoLimits(base)!.slides
    // Kort side om side: hvert av dem har et minstemål, og det gjør raden bred.
    const columns = (count: number): Presentation => {
      const slide = contentAt(base, 1)
      const root: LayoutNode = {
        id: 'n_row',
        kind: 'split',
        axis: 'x',
        weights: Array.from({ length: count }, () => 1),
        children: Array.from({ length: count }, (_, index) => ({
          id: `n_${index}`,
          kind: 'leaf' as const,
          content: createUntitledCard(),
        })),
      }
      const [front, ...rest] = base.slides
      return {
        ...base,
        slides: [front, ...rest.map((entry) => (entry.id === slide.id ? { ...slide, root } : entry))],
      }
    }
    const some = logoLimits(columns(4))!.slides
    expect(some).toBeLessThan(before)
    expect(deckLogoLayout(columns(4))?.slides?.height).toBe(some)
    const crowded = columns(40)
    expect(logoLimits(crowded)!.slides).toBeLessThan(LOGO_MIN_HEIGHT)
    expect(deckLogoLayout(crowded)?.slides).toBeNull()
    expect(geometryForDeck(crowded).logo).toBeNull()
  })

  it('husker svaret for det samme dekket', () => {
    const presentation = withLogo(deck(), logo())
    expect(deckLogoLayout(presentation)).toBe(deckLogoLayout({ ...presentation }))
    const retitled = unwrap(
      setSlideTitle(presentation, contentAt(presentation, 1).id, titleDoc('Ny')),
    )
    expect(deckLogoLayout(retitled)).not.toBe(deckLogoLayout(presentation))
  })
})

describe('logoens største høyde og fremdriftsindikatoren', () => {
  it('gir vanlige slides stripen tilbake når indikatoren er av', () => {
    // En høy, smal logo øverst: høyden, ikke bredden, setter grensen.
    const on = withLogo(deck(), logo({ aspect: 0.1, slides: { visible: true, position: 'top-left', height: SLIDE_HEIGHT, titleRow: false } }))
    const off = { ...on, theme: { ...on.theme, progressIndicator: false } }
    expect(logoLimits(off)!.slides - logoLimits(on)!.slides).toBe(PROGRESS_BAR_HEIGHT)
  })
})

describe('logo på inndelinger', () => {
  const placements: LogoSectionPlacement[] = ['above', 'below']

  for (const placement of placements) {
    for (const aspect of [0.1, 0.5, 2, 8, 20]) {
      it(`${placement}, forhold ${aspect}: midtstilt og klar av begge linjene og indikatoren`, () => {
        for (const progressIndicator of [true, false]) {
          const logoDeck = withLogo(
            deck(),
            logo({ aspect, sections: { visibility: 'all', placement, height: SLIDE_HEIGHT } }),
          )
          const presentation = { ...logoDeck, theme: { ...logoDeck.theme, progressIndicator } }
          const layout = deckLogoLayout(presentation)
          const options = sectionGeometryForTheme(presentation.theme)
          const geometry = computeSectionGeometry(options)
          for (const index of [0, 2]) {
            const floor = sectionFloor(presentation.theme)
            const section = sectionAt(presentation, index)
            const rect = sectionLogoRect(layout, section, presentation.theme)!
            expect(rect.height).toBeGreaterThanOrEqual(LOGO_MIN_HEIGHT)
            expect(rect.x + rect.width / 2).toBeCloseTo(SLIDE_WIDTH / 2)
            expect(rect.x).toBeGreaterThanOrEqual(options.inset! - EPSILON)
            expect(rect.y).toBeGreaterThanOrEqual(options.inset! - EPSILON)
            expect(rect.y + rect.height).toBeLessThanOrEqual(floor - options.inset! + EPSILON)
            // Begge linjene slik editoren tegner dem, også den tomme plassholderen.
            const block = {
              ...geometry.blockRect,
              y: geometry.blockRect.y - options.gap!,
              height: geometry.blockRect.height + options.gap! * 2,
            }
            expect(overlaps(rect, block)).toBe(false)
          }
        }
      })
    }
  }

  it('står midt mellom linjene og sidens faktiske kant, med og uten underoverskrift', () => {
    const presentation = withLogo(
      deck(),
      logo({ sections: { visibility: 'all', placement: 'below', height: 40 } }),
    )
    const layout = deckLogoLayout(presentation)
    const geometry = computeSectionGeometry(sectionGeometryForTheme(presentation.theme))
    const centre = (rect: Rect) => rect.y + rect.height / 2

    // Forsiden har underoverskrift og fremdriftsindikator som de andre sidene
    // (§ 15.6 F): oversiden av indikatoren.
    const front = sectionLogoRect(layout, sectionAt(presentation, 0), presentation.theme)!
    const frontBottom = geometry.blockRect.y + geometry.blockRect.height
    expect(centre(front)).toBeCloseTo((frontBottom + SLIDE_HEIGHT - PROGRESS_BAR_HEIGHT) / 2, 9)

    // Uten indikator i temaet er gulvet slidens bunn.
    const off = { ...presentation, theme: { ...presentation.theme, progressIndicator: false } }
    const offGeometry = computeSectionGeometry(sectionGeometryForTheme(off.theme))
    const frontOff = sectionLogoRect(deckLogoLayout(off), sectionAt(off, 0), off.theme)!
    expect(centre(frontOff)).toBeCloseTo((offGeometry.blockRect.y + offGeometry.blockRect.height + SLIDE_HEIGHT) / 2, 9)

    // En senere inndeling uten underoverskrift: overskriftens underkant, og
    // oversiden av indikatoren.
    const later = sectionLogoRect(layout, sectionAt(presentation, 2), presentation.theme)!
    const area = geometry.areaRect
    const titleBottom = area.y + (area.height + geometry.titlePillHeight) / 2
    expect(centre(later)).toBeCloseTo((titleBottom + SLIDE_HEIGHT - PROGRESS_BAR_HEIGHT) / 2, 9)

    // Og over overskriften: midt mellom slidens overkant og overskriftens overkant.
    const above = withLogo(deck(), logo({ sections: { visibility: 'all', placement: 'above', height: 40 } }))
    const aboveLayout = deckLogoLayout(above)
    expect(centre(sectionLogoRect(aboveLayout, sectionAt(above, 0), above.theme)!)).toBeCloseTo(
      geometry.blockRect.y / 2,
      9,
    )
    const titleTop = area.y + (area.height - geometry.titlePillHeight) / 2
    expect(centre(sectionLogoRect(aboveLayout, sectionAt(above, 2), above.theme)!)).toBeCloseTo(titleTop / 2, 9)
  })

  it('står bare på forsiden når det er valgt', () => {
    const presentation = withLogo(deck(), logo({ sections: { visibility: 'front', placement: 'below', height: 80 } }))
    const layout = deckLogoLayout(presentation)
    expect(sectionLogoRect(layout, sectionAt(presentation, 0), presentation.theme)).not.toBeNull()
    expect(sectionLogoRect(layout, sectionAt(presentation, 2), presentation.theme)).toBeNull()
  })

  it('står ikke på noen inndeling når det er valgt', () => {
    const presentation = withLogo(deck(), logo({ sections: { visibility: 'none', placement: 'above', height: 80 } }))
    expect(deckLogoLayout(presentation)?.sections).toBeNull()
  })

  it('har samme størrelse på alle inndelingene', () => {
    const presentation = withLogo(deck(), logo({ sections: { visibility: 'all', placement: 'above', height: SLIDE_HEIGHT } }))
    const layout = deckLogoLayout(presentation)
    const front = sectionLogoRect(layout, sectionAt(presentation, 0), presentation.theme)!
    const later = sectionLogoRect(layout, sectionAt(presentation, 2), presentation.theme)!
    expect(front.height).toBe(later.height)
    expect(front.width).toBe(later.width)
  })
})

describe('logoen dras på stagen (§ 15.3)', () => {
  const slidePage: LogoPage = { kind: 'slide', title: 'center' }

  it('slår en endring sammen med det som står, uten å røre den andre gruppen', () => {
    const before = logo()
    const after = patchedLogo(before, logoGroupPatch('slides', { choice: 'left', height: 50 }))
    expect(after.slides).toEqual({ visible: true, position: 'left', height: 50, titleRow: false })
    expect(after.sections).toEqual(before.sections)
    const placed = patchedLogo(before, logoGroupPatch('sections', { choice: 'below' }))
    expect(placed.sections).toMatchObject({ placement: 'below', height: 160 })
    // Et dekk uten logo får ingen av en endring.
    const bare = createPresentation({ title: 'x' })
    expect(withLogoPatch(bare, { slides: { height: 50 } })).toBe(bare)
  })

  it('tilbyr hver plass med sentrum der logoen faktisk ville stått', () => {
    const presentation = withLogo(deck(), logo())
    const targets = logoMoveTargets(presentation, slidePage)
    expect(targets.map((target) => target.choice)).toEqual([...LOGO_SLIDE_POSITIONS])
    for (const target of targets) {
      const moved = withLogoPatch(presentation, logoGroupPatch('slides', { choice: target.choice }))
      const rect = logoRectOnPage(deckLogoLayout(moved), slidePage, moved.theme)!
      expect(target.centre.x).toBeCloseTo(rect.x + rect.width / 2, 6)
      expect(target.centre.y).toBeCloseTo(rect.y + rect.height / 2, 6)
    }
  })

  it('tilbyr ikke en plass der logoen ikke får plass', () => {
    // En svært bred logo får plass i en vannrett stripe over hele bredden, men
    // ikke i en loddrett stripe ved siden av hovedsonen.
    const presentation = withLogo(deck(), logo({ aspect: 62 }))
    const choices = logoMoveTargets(presentation, slidePage).map((target) => target.choice)
    expect(choices.length).toBeGreaterThan(0)
    expect(choices.length).toBeLessThan(LOGO_SLIDE_POSITIONS.length)
    for (const choice of choices) {
      const moved = withLogoPatch(presentation, logoGroupPatch('slides', { choice }))
      expect(deckLogoLayout(moved)?.slides).not.toBeNull()
    }
    for (const choice of LOGO_SLIDE_POSITIONS.filter((each) => !choices.includes(each))) {
      const moved = withLogoPatch(presentation, logoGroupPatch('slides', { choice }))
      expect(deckLogoLayout(moved)?.slides ?? null).toBeNull()
    }
  })

  it('tilbyr over og under overskriften på en inndeling', () => {
    const presentation = withLogo(deck(), logo())
    const page: LogoPage = { kind: 'section', section: sectionAt(presentation, 0) }
    const targets = logoMoveTargets(presentation, page)
    expect(targets.map((target) => target.choice)).toEqual(['above', 'below'])
    expect(targets[0].centre.y).toBeLessThan(targets[1].centre.y)
    expect(targets[0].centre.x).toBeCloseTo(SLIDE_WIDTH / 2, 6)
  })

  it('velger den nærmeste plassen, men bytter ikke før en annen er tydelig nærmere', () => {
    const targets = [
      { choice: 'top-left' as const, centre: { x: 100, y: 100 } },
      { choice: 'top' as const, centre: { x: 800, y: 100 } },
    ]
    expect(nearestLogoTarget(targets, { x: 200, y: 100 }, 'top', LOGO_MOVE_HYSTERESIS)).toBe('top-left')
    // Midt mellom de to: den logoen står på, vinner.
    expect(nearestLogoTarget(targets, { x: 450, y: 100 }, 'top', LOGO_MOVE_HYSTERESIS)).toBe('top')
    expect(nearestLogoTarget(targets, { x: 450, y: 100 }, 'top-left', LOGO_MOVE_HYSTERESIS)).toBe('top-left')
    // Litt forbi midten er ikke nok …
    expect(nearestLogoTarget(targets, { x: 440, y: 100 }, 'top', LOGO_MOVE_HYSTERESIS)).toBe('top')
    // … men godt forbi er det.
    expect(nearestLogoTarget(targets, { x: 400, y: 100 }, 'top', LOGO_MOVE_HYSTERESIS)).toBe('top-left')
    // Uten noe å velge mellom står den.
    expect(nearestLogoTarget([], { x: 0, y: 0 }, 'bottom', LOGO_MOVE_HYSTERESIS)).toBe('bottom')
  })

  /** Et dekk med logoen på vanlige slides slik testen vil ha den. */
  function slideDeck(slides: Partial<ThemeLogo['slides']>, theme: Partial<Presentation['theme']> = {}): Presentation {
    const base = deck()
    return withLogo(
      { ...base, theme: { ...base.theme, ...theme } },
      logo({ slides: { visible: true, position: 'top-right', height: 72, titleRow: false, ...slides } }),
    )
  }

  /** Kanten et håndtak drar, med fortegn slik at større er lenger bort fra sentrum. */
  function outward(rect: Rect, handle: LogoHandle, axis: 'x' | 'y'): number {
    const direction = LOGO_HANDLE_DIRECTION[handle][axis]
    const start = axis === 'x' ? rect.x : rect.y
    return direction < 0 ? -start : start + (axis === 'x' ? rect.width : rect.height)
  }

  /**
   * Drar håndtaket `distance` bort fra sentrum langs aksen og svarer med
   * høyden det ga, og hvor langt kanten faktisk flyttet seg, i den
   * forhåndsviste logoen og i dekket med høyden lagret.
   */
  function drag(presentation: Presentation, page: LogoPage, handle: LogoHandle, axis: 'x' | 'y', distance: number) {
    const layout = deckLogoLayout(presentation)!
    const before = logoRectOnPage(layout, page, presentation.theme)!
    const direction = LOGO_HANDLE_DIRECTION[handle][axis]
    const delta = { x: 0, y: 0, [axis]: distance * direction }
    const limit = logoLimits(presentation)!.slides
    const height = resizedLogoHeight({ layout, page, theme: presentation.theme, handle, delta, limit })
    const saved = withLogoPatch(presentation, logoGroupPatch(logoGroupOf(page), { height }))
    const after = logoRectOnPage(deckLogoLayout(saved), page, saved.theme)!
    const preview = logoRectAtHeight(layout, page, presentation.theme, height)!
    expect(preview).toEqual(after)
    return { height, moved: outward(after, handle, axis) - outward(before, handle, axis), limit }
  }

  it('vokser bort fra sentrum og krymper mot det, med formen beholdt', () => {
    // Fast mot høyre og øvre kant: nedre kant følger pekeren én til én.
    const corner = slideDeck({})
    expect(drag(corner, slidePage, 's', 'y', 20).height).toBe(92)
    expect(drag(corner, slidePage, 's', 'y', -20).height).toBe(52)
    // Bredden blir høyde gjennom formen: 40 bredere er 20 høyere.
    expect(drag(corner, slidePage, 'w', 'x', 40).height).toBe(92)
    // Et hjørne følger den aksen som gir størst endring.
    expect(drag(corner, slidePage, 'sw', 'y', 30).height).toBe(102)
    // Midt på nedre kant vokser logoen like mye til begge sider.
    expect(drag(slideDeck({ position: 'bottom' }), slidePage, 'e', 'x', 10).height).toBe(82)
  })

  it('holder høyden mellom minstemålet og det gruppen har plass til', () => {
    for (const position of LOGO_SLIDE_POSITIONS) {
      for (const titleRow of [false, true]) {
        const presentation = slideDeck({ position, titleRow })
        const layout = deckLogoLayout(presentation)!
        const limit = logoLimits(presentation)!.slides
        for (const handle of logoHandlesFor(layout, slidePage, presentation.theme)) {
          const away = LOGO_HANDLE_DIRECTION[handle]
          const far = (sign: number) => ({ x: 5000 * sign * away.x, y: 5000 * sign * away.y })
          const resize = (delta: { x: number; y: number }) =>
            resizedLogoHeight({ layout, page: slidePage, theme: presentation.theme, handle, delta, limit })
          expect(resize(far(1)), `${position} ${titleRow} ${handle}`).toBe(limit)
          expect(resize(far(-1)), `${position} ${titleRow} ${handle}`).toBe(LOGO_MIN_HEIGHT)
        }
      }
    }
  })

  it('tilbyr bare håndtak på kanter som flytter seg når logoen vokser', () => {
    const at = (position: LogoSlidePosition) => {
      const presentation = slideDeck({ position })
      return logoHandlesFor(deckLogoLayout(presentation)!, slidePage, presentation.theme).sort()
    }
    // Fast mot høyre og nedre kant: bare venstre og øvre side kan flytte seg.
    expect(at('bottom-right')).toEqual(['n', 'nw', 'w'])
    expect(at('top-left')).toEqual(['e', 's', 'se'])
    // Midt på nedre kant: vokser til begge sider, men ikke nedover.
    expect(at('bottom')).toEqual(['e', 'n', 'ne', 'nw', 'w'])
    // Midt på høyre kant: vokser opp og ned, men ikke mot høyre.
    expect(at('right')).toEqual(['n', 'nw', 's', 'sw', 'w'])
    const presentation = withLogo(deck(), logo())
    expect(
      logoHandlesFor(deckLogoLayout(presentation)!, { kind: 'section', section: sectionAt(presentation, 0) }, presentation.theme),
    ).toEqual([...LOGO_HANDLES])
  })

  it('lar et tilbudt håndtak følge pekeren: kanten flytter seg like langt som pekeren', () => {
    for (const position of LOGO_SLIDE_POSITIONS) {
      for (const titleRow of [false, true]) {
        const presentation = slideDeck({ position, titleRow })
        const layout = deckLogoLayout(presentation)!
        for (const handle of logoHandlesFor(layout, slidePage, presentation.theme)) {
          for (const axis of ['x', 'y'] as const) {
            if (LOGO_HANDLE_DIRECTION[handle][axis] === 0) continue
            for (const distance of [10, -10]) {
              const { moved } = drag(presentation, slidePage, handle, axis, distance)
              expect(moved, `${position} ${titleRow} ${handle} ${axis} ${distance}`).toBeCloseTo(distance, 0)
            }
          }
        }
      }
    }
  })

  describe('på tittelens rad (§ 15.6 E)', () => {
    const titleHeight = geometryForTheme(deck().theme).titleHeight
    const left: LogoPage = { kind: 'slide', title: 'left' }

    it('midtstiller en logo lavere enn tittelen, og den vokser både opp og ned med pekeren', () => {
      const presentation = slideDeck({ titleRow: true, height: 24 })
      expect(logoHandlesFor(deckLogoLayout(presentation)!, slidePage, presentation.theme).sort()).toEqual([
        'n',
        'nw',
        's',
        'sw',
        'w',
      ])
      // 10 nedover: kanten følger pekeren, og logoen vokser 20, like mye opp som ned.
      expect(drag(presentation, slidePage, 's', 'y', 10)).toMatchObject({ height: 44, moved: 10 })
      expect(drag(presentation, slidePage, 'n', 'y', 10)).toMatchObject({ height: 44, moved: 10 })
    })

    it('lar en logo høyere enn tittelen stå fast mot overkanten', () => {
      const presentation = slideDeck({ titleRow: true, height: titleHeight + 20 })
      expect(logoHandlesFor(deckLogoLayout(presentation)!, slidePage, presentation.theme).sort()).toEqual([
        's',
        'sw',
        'w',
      ])
      expect(drag(presentation, slidePage, 's', 'y', 10)).toMatchObject({ height: titleHeight + 30, moved: 10 })
    })

    it('følger pekeren over grensen der logoen blir høyere enn tittelen, begge veier', () => {
      const below = slideDeck({ titleRow: true, height: titleHeight - 6 })
      // Nedre kant: 3 enheter igjen til raden med halv fart, så 7 med full.
      expect(drag(below, slidePage, 's', 'y', 10)).toMatchObject({ height: titleHeight + 7, moved: 10 })
      const above = slideDeck({ titleRow: true, height: titleHeight + 7 })
      expect(drag(above, slidePage, 's', 'y', -10)).toMatchObject({ height: titleHeight - 6, moved: -10 })
      // Øvre kant når radens overkant når logoen er like høy som tittelen, og stopper der.
      const { height, moved } = drag(below, slidePage, 'n', 'y', 40)
      expect(height).toBe(titleHeight)
      expect(moved).toBeCloseTo(3, 5)
    })

    it('står i egen stripe, fast mot overkanten, når sliden ikke kan dele rad', () => {
      const presentation = slideDeck({ titleRow: true, height: 24 }, { slideTitleStyle: 'edge-pill' })
      const right: LogoPage = { kind: 'slide', title: 'right' }
      for (const page of [right, { kind: 'slide', title: null } as LogoPage]) {
        expect(logoHandlesFor(deckLogoLayout(presentation)!, page, presentation.theme).sort()).toEqual([
          's',
          'sw',
          'w',
        ])
        expect(drag(presentation, page, 's', 'y', 10)).toMatchObject({ height: 34, moved: 10 })
      }
      // En venstrejustert kantpille deler fortsatt rad med logoen til høyre.
      expect(drag(presentation, left, 's', 'y', 10)).toMatchObject({ height: 44, moved: 10 })
    })
  })
})
