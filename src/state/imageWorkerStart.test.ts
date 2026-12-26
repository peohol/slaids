// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MODULE_UNAVAILABLE_MESSAGE } from './appVersion'
import { createRasterProcessor } from './imageOptimization'
import type { RasterJob } from '../domain/rasterOptimization'

describe('arbeideren som ikke kan startes (sak #261)', () => {
  /** En arbeider hvis fil ikke finnes: nettleseren sender én `error` uten melding. */
  class MissingWorker {
    onmessage: ((event: MessageEvent) => void) | null = null
    onerror: ((event: Event & { message?: string }) => void) | null = null
    posted = 0
    constructor() {
      setTimeout(() => this.onerror?.(new Event('error')), 0)
    }
    postMessage(): void {
      this.posted += 1
    }
    terminate(): void {}
  }

  afterEach(() => vi.unstubAllGlobals())

  it('avviser jobben med en forståelig feil, også jobber sendt etterpå, i stedet for å vente for alltid', async () => {
    vi.stubGlobal('Worker', MissingWorker)
    const processor = createRasterProcessor()
    const job = (): RasterJob => ({ bytes: new Uint8Array([1, 2, 3]) }) as unknown as RasterJob
    await expect(processor.process(job())).rejects.toThrow(MODULE_UNAVAILABLE_MESSAGE)
    await expect(processor.process(job())).rejects.toThrow(MODULE_UNAVAILABLE_MESSAGE)
    processor.dispose()
  })
})
