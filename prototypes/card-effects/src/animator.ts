/**
 * Én animator for hele prøvesiden, slik § 14.2 (etappe 3) beskriver den: én
 * WebGL-kontekst og én `requestAnimationFrame`-løkke. Gradienten tegnes én gang
 * per bilde og kopieres til lerretene som viser den – bakgrunnen og eventuelt
 * fyllagene i kortene. Kortenes uskarphet trenger ingen egen animator: den er
 * nettleserens `backdrop-filter`, som tegnes på nytt når bakgrunnen endres.
 */

import { frameAt } from '../../../src/domain/mesh/animation'
import { defaultAnimatedDocument } from '../../../src/domain/mesh/presets'
import { createCanvasRenderer, type CanvasRenderer } from '../../../src/ui/mesh'

/** Oppløsningen gradienten tegnes i; den er glatt og skaleres opp uten tap. */
const SOURCE_WIDTH = 640
const SOURCE_HEIGHT = 360

export class MeshAnimator {
  private readonly source = document.createElement('canvas')
  private readonly renderer: CanvasRenderer | null
  private readonly targets = new Set<HTMLCanvasElement>()
  private readonly doc = defaultAnimatedDocument()
  private frame: number | null = null
  private readonly start = performance.now()
  /** Bilder tegnet så langt (for målingene). */
  rendered = 0

  constructor() {
    this.source.width = SOURCE_WIDTH
    this.source.height = SOURCE_HEIGHT
    this.renderer = createCanvasRenderer(this.source, { gamut: 'srgb' })
  }

  get kind(): CanvasRenderer['kind'] | 'none' {
    return this.renderer?.kind ?? 'none'
  }

  /**
   * Vis selve WebGL-lerretet i `host` (bakgrunnen): ingen kopi. Gir tilbake en
   * funksjon som slutter.
   */
  mount(host: HTMLElement): () => void {
    this.source.className = 'lab-backdrop-canvas'
    host.append(this.source)
    this.mounted = true
    this.run()
    return () => {
      this.source.remove()
      this.mounted = false
      if (this.targets.size === 0) this.stop()
    }
  }

  private mounted = false

  /** Vis en kopi av gradienten i `canvas` fra neste bilde av. Gir tilbake en funksjon som slutter. */
  attach(canvas: HTMLCanvasElement): () => void {
    canvas.width = SOURCE_WIDTH
    canvas.height = SOURCE_HEIGHT
    this.targets.add(canvas)
    this.draw()
    this.run()
    return () => {
      this.targets.delete(canvas)
      if (this.targets.size === 0 && !this.mounted) this.stop()
    }
  }

  private draw(): void {
    if (!this.renderer) return
    const t = (performance.now() - this.start) / 1000
    this.renderer.render(frameAt(this.doc, t))
    this.rendered++
    for (const target of this.targets) target.getContext('2d')?.drawImage(this.source, 0, 0)
  }

  private run(): void {
    if (this.frame !== null) return
    const tick = () => {
      this.draw()
      this.frame = requestAnimationFrame(tick)
    }
    this.frame = requestAnimationFrame(tick)
  }

  private stop(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame)
    this.frame = null
  }
}
