import { beforeEach, describe, expect, it } from 'vitest'
import { animatedFrame, clockAt, MAX_NAME_LENGTH, overrideKey, parseDocument, serializeDocument } from '../../../../src/domain/mesh'
import { useStore } from './store'

const initial = useStore.getState()

describe('punktregler og navn i grensesnittets tilstand', () => {
  beforeEach(() => useStore.setState(initial, true))

  it('fjerner en låst farge med beskjed når punktet forsvinner, i stedet for å flytte den til et annet punkt', () => {
    useStore.setState({ mode: 'animated' })
    useStore.getState().updateAnimation((a) => ({ ...a, overrides: { [overrideKey(1, 1)]: { locked: true } } }))
    useStore.getState().resize(2, 3)
    useStore.getState().resize(2, 2)
    const doc = useStore.getState().docs.animated
    expect(doc.animation!.overrides).toEqual({})
    expect(useStore.getState().notice?.text).toMatch(/fjernet/)
    // Og den dukker ikke opp igjen ved ny utvidelse.
    useStore.getState().resize(3, 3)
    expect(useStore.getState().docs.animated.animation!.overrides).toEqual({})
  })

  it('lar regelen følge punktet når punktet finnes også etterpå', () => {
    useStore.setState({ mode: 'animated' })
    // Øverste høyre hjørne er hjørnet også i 2 × 2 og tilbake i 3 × 3.
    useStore.getState().updateAnimation((a) => ({ ...a, overrides: { [overrideKey(0, 2)]: { hue: 90 } } }))
    useStore.getState().resize(2, 2)
    expect(useStore.getState().docs.animated.animation!.overrides).toEqual({ [overrideKey(0, 1)]: { hue: 90 } })
    useStore.getState().resize(3, 3)
    expect(useStore.getState().docs.animated.animation!.overrides).toEqual({ [overrideKey(0, 2)]: { hue: 90 } })
  })

  it('tar ikke med punktregler fra forrige animasjon til et nytt rutenett, men beholder resten', () => {
    useStore.setState({ mode: 'animated' })
    useStore.getState().updateAnimation((a) => ({ ...a, overrides: { [overrideKey(1, 1)]: { locked: true } }, seed: 4242 }))
    useStore.getState().setMode('static')
    useStore.getState().animateStatic()
    const animation = useStore.getState().docs.animated.animation!
    expect(animation.overrides).toEqual({})
    expect(animation.seed).toBe(4242)
    expect(useStore.getState().notice?.text).toMatch(/Punktreglene/)
  })

  it('gir et fryst bilde et navn som holder seg innenfor grensen, så det kan åpnes igjen', () => {
    useStore.setState({ mode: 'animated' })
    useStore.getState().rename('n'.repeat(MAX_NAME_LENGTH + 50))
    const doc = useStore.getState().docs.animated
    expect(doc.name).toHaveLength(MAX_NAME_LENGTH)
    useStore.getState().freezeToStatic(animatedFrame(doc.mesh, doc.animation!, clockAt(doc.animation!, 3)))
    const frozen = useStore.getState().docs.static
    expect(frozen.name.endsWith(' (fryst)')).toBe(true)
    expect(frozen.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH)
    expect(parseDocument(serializeDocument(frozen)).ok).toBe(true)
  })

  it('lar det valgte punktet følge samme punkt når rutenettet endres, eller velger ingenting', () => {
    const { resize, select } = useStore.getState()
    useStore.setState({ mode: 'animated' })
    // Midten av 3 × 3 finnes ikke i 3 × 2: ingenting skal være valgt (ikke nederste venstre hjørne).
    select(4)
    resize(3, 2)
    expect(useStore.getState().selected).toBeNull()
    // Øverste høyre hjørne er fortsatt øverste høyre hjørne.
    resize(3, 3)
    select(2)
    resize(2, 2)
    expect(useStore.getState().selected).toBe(1)
    // Statisk: midten av 3 × 3 er midten av 5 × 5.
    useStore.setState({ mode: 'static' })
    useStore.getState().select(4)
    useStore.getState().resize(5, 5)
    expect(useStore.getState().selected).toBe(12)
  })
})
