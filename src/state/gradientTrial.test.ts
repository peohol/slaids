/**
 * Prøven av gradienter (§ 14.1): slått på i denne filen alene, for bryteren er
 * modultilstand som varer resten av kjøringen.
 */
import { describe, expect, it } from 'vitest'
import { gradientFillsEnabled, normalizeFill } from '../domain/fill'
import { BUILT_IN_GRADIENTS, startingGradient } from '../domain/gradientLibrary'
import { createPresentation } from '../domain/presentation'
import { validatePresentation } from '../domain/schema'
import type { SectionSlide } from '../domain/types'
import { colorSubmenu } from '../ui/editor/contextMenu/textMenu'
import { repository } from '../persistence/activeRepository'
import { SlaidsDatabase } from '../persistence/db'
import { GRADIENT_TRIAL_DATABASE, startGradientTrial } from './gradientTrial'

const HAV = BUILT_IN_GRADIENTS[0].gradient

describe('prøven av gradienter', () => {
  it('er av til den blir bedt om', () => {
    expect(startGradientTrial('')).toBe(false)
    expect(gradientFillsEnabled()).toBe(false)
    const presentation = createPresentation({ title: 'Prøve' })
    ;(presentation.slides[0] as SectionSlide).backgroundColor = HAV
    expect(validatePresentation(JSON.parse(JSON.stringify(presentation))).ok).toBe(false)
    expect(colorSubmenu('c', 'Farge', null, null, () => undefined)).toMatchObject({
      entries: [{ kind: 'swatches', gradients: false }],
    })
  })

  it('slår gradientene på i en lokal fane, for skjemaet, kommandoene og menyene', () => {
    expect(startGradientTrial('?gradienter')).toBe(true)
    expect(gradientFillsEnabled()).toBe(true)
    expect(normalizeFill(HAV)).toEqual({ ok: true, value: HAV })

    const presentation = createPresentation({ title: 'Prøve' })
    ;(presentation.slides[0] as SectionSlide).backgroundColor = HAV
    expect(validatePresentation(JSON.parse(JSON.stringify(presentation))).ok).toBe(true)

    expect(colorSubmenu('c', 'Farge', HAV, null, () => undefined)).toMatchObject({
      entries: [{ kind: 'swatches', gradients: true, value: HAV }],
    })
  })

  it('lagrer i sin egen database, så en vanlig fane aldri møter en gradient', async () => {
    const presentation = createPresentation({ title: 'Bare i prøven' })
    ;(presentation.slides[0] as SectionSlide).backgroundColor = HAV
    await repository.savePresentation(presentation)
    const trial = new SlaidsDatabase(GRADIENT_TRIAL_DATABASE)
    const ordinary = new SlaidsDatabase()
    expect(await trial.presentations.get(presentation.id)).toBeTruthy()
    expect(await ordinary.presentations.get(presentation.id)).toBeUndefined()
    trial.close()
    ordinary.close()
  })
})

describe('startingGradient', () => {
  it('kopierer en gradient, og lager en av en farge, bort fra tekstfargen', () => {
    expect(startingGradient(HAV)).toBe(HAV)
    const dark = startingGradient('#1d5f86')
    expect(dark.stops.map((stop) => stop.color)).toEqual(['#1d5f86', '#133e57'])
    const light = startingGradient('#e6d6b8')
    expect(light.stops[0].color).toBe('#e6d6b8')
    expect(light.stops[1].color > '#e6d6b8').toBe(true)
  })
})
