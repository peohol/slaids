/**
 * Avspillingen: hva «neste» og «forrige» gjør, og når et automatisk nøkkelbilde
 * begynner. Kjenner ikke sliden; verten tegner og animerer. Den samme brukes i
 * forhåndsvisningen i editoren og i presentasjonsmodus.
 */

export interface Position {
  slide: number
  keyframe: number
}

export interface PlaybackHost {
  slideCount(): number
  /** Antall nøkkelbilder på en slide; en slide uten har én tilstand. */
  stateCount(slide: number): number
  /** Ventetiden før et automatisk nøkkelbilde, eller `null` når det venter på klikk. */
  autoWait(position: Position): number | null
  /** Vis en tilstand uten animasjon. */
  show(position: Position): void
  /** Spill overgangen inn til en tilstand. `done` kalles når alt er framme. */
  play(position: Position, done: () => void): { finish(): void; cancel(): void }
  /** Spill samme overgang tilbake til nøkkelbildet før. Uten den er «forrige» momentan. */
  playBack?(position: Position, done: () => void): { finish(): void; cancel(): void }
  /** Ingenting mer skjer av seg selv. */
  rested?(): void
  /** «Neste» etter siste tilstand. */
  ended?(): void
}

export type Phase = 'idle' | 'playing' | 'waiting'

export class Playback {
  private phaseNow: Phase = 'idle'
  private running: { finish(): void; cancel(): void } | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  /** Satt av «forrige»: foredragsholderen skal kunne bli stående. */
  private held = false
  private closed = false
  private readonly host: PlaybackHost
  private at: Position

  constructor(host: PlaybackHost, start: Position) {
    this.host = host
    this.at = start
    host.show(start)
    this.settle()
  }

  get position(): Position {
    return this.at
  }

  get phase(): Phase {
    return this.phaseNow
  }

  next(): void {
    if (this.closed) return
    this.held = false
    if (this.phaseNow === 'playing') {
      this.running?.finish()
      return
    }
    this.clearTimer()
    this.advance()
  }

  previous(): void {
    if (this.closed) return
    this.interrupt()
    this.held = true
    const { slide, keyframe } = this.at
    if (keyframe > 0 && this.host.playBack) this.run({ slide, keyframe: keyframe - 1 }, this.host.playBack.bind(this.host))
    else if (keyframe > 0) this.jump({ slide, keyframe: keyframe - 1 })
    else if (slide > 0) this.jump({ slide: slide - 1, keyframe: this.host.stateCount(slide - 1) - 1 })
  }

  /** Direkte hopp: riktig tilstand med en gang, uten det som ligger mellom. */
  goTo(position: Position): void {
    if (this.closed) return
    this.interrupt()
    this.held = false
    this.jump(position)
    this.settle()
  }

  /** Ingen tidsstyrt hendelse overlever dette. */
  close(): void {
    this.interrupt()
    this.closed = true
  }

  private jump(position: Position): void {
    this.at = position
    this.phaseNow = 'idle'
    this.host.show(position)
  }

  private run(target: Position, play: PlaybackHost['play']): void {
    this.at = target
    this.phaseNow = 'playing'
    let finished = false
    const running = play(target, () => {
      finished = true
      this.running = null
      this.settle()
    })
    // En momentan overgang er ferdig før den rekker å bli holdt.
    if (!finished) this.running = running
  }

  private advance(): void {
    const { slide, keyframe } = this.at
    if (keyframe + 1 < this.host.stateCount(slide)) {
      this.run({ slide, keyframe: keyframe + 1 }, this.host.play.bind(this.host))
      return
    }
    if (slide + 1 < this.host.slideCount()) {
      this.jump({ slide: slide + 1, keyframe: 0 })
      this.settle()
      return
    }
    this.phaseNow = 'idle'
    this.host.ended?.()
  }

  private settle(): void {
    this.phaseNow = 'idle'
    if (this.closed || this.held) return
    const { slide, keyframe } = this.at
    const wait = keyframe + 1 < this.host.stateCount(slide) ? this.host.autoWait({ slide, keyframe: keyframe + 1 }) : null
    if (wait === null) {
      this.host.rested?.()
      return
    }
    this.phaseNow = 'waiting'
    this.timer = setTimeout(() => {
      this.timer = null
      this.advance()
    }, wait)
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  private interrupt(): void {
    this.clearTimer()
    this.running?.cancel()
    this.running = null
    this.phaseNow = 'idle'
  }
}
