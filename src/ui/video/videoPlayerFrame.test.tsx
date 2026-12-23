/**
 * Spillerens kanal til verten (§ 26.1, 1A.3): seerens siste ønske gjelder også
 * før kanalen finnes. En fane som skjules mens rammen ennå laster, gir en
 * lastekommando uten avspilling, og ingenting starter når fanen vises igjen.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { HostVideoReference, VideoMedia } from '../../domain/types'
import { videoMedia } from '../../domain/video'
import type { PlayerCommand } from '../../video/protocol'
import { VideoPlayerFrame } from './VideoPlayerFrame'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ORIGIN = 'https://player.test'

function media(
  source: HostVideoReference = { provider: 'youtube', videoId: 'M7lc1UVf-VE' },
): VideoMedia & { source: HostVideoReference } {
  const result = videoMedia(source, {}, 'Demo')
  if (!result.ok) throw new Error('ugyldig video')
  return { ...result.value, source }
}

let visibility: DocumentVisibilityState = 'visible'
let sent: PlayerCommand[] = []
let root: Root | null = null

let channel: FakeChannel | null = null

/** En kanal som bare noterer det Slaids sender til verten. */
class FakeChannel {
  constructor() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    channel = this
  }
  port1 = {
    onmessage: null as ((message: { data: unknown }) => void) | null,
    postMessage: (command: PlayerCommand) => sent.push(command),
    close: () => {},
  }
  port2 = {}
}

beforeEach(() => {
  visibility = 'visible'
  sent = []
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  vi.stubGlobal('MessageChannel', FakeChannel)
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function setVisibility(next: DocumentVisibilityState): void {
  visibility = next
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

/** Monterer spilleren; rammen er ikke koblet til før `frameLoaded()`. */
function mount(play = true, video = media(), onIdleChange?: (idle: boolean) => void) {
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root?.render(<VideoPlayerFrame video={video} origin={ORIGIN} play={play} onFailure={() => {}} onIdleChange={onIdleChange} />))
  const frame = container.querySelector('iframe')
  if (!frame?.contentWindow) throw new Error('ingen ramme')
  const init = vi.spyOn(frame.contentWindow, 'postMessage').mockImplementation(() => {})
  return {
    init,
    frameLoaded: () =>
      act(() => {
        frame.dispatchEvent(new Event('load'))
      }),
  }
}

describe('VideoPlayerFrame', () => {
  it('laster og spiller når seeren ba om det og fanen vises', () => {
    const player = mount()
    player.frameLoaded()
    expect(player.init).toHaveBeenCalledTimes(1)
    expect(player.init.mock.calls[0][1]).toBe(ORIGIN)
    expect(sent).toEqual([expect.objectContaining({ type: 'load', play: true })])
  })

  it('en fane som skjules før kanalen finnes, laster uten å starte, også når den vises igjen', () => {
    const player = mount()
    setVisibility('hidden')
    setVisibility('visible')
    player.frameLoaded()
    expect(sent).toEqual([expect.objectContaining({ type: 'load', play: false })])
    setVisibility('visible')
    expect(sent.filter((command) => command.type === 'play')).toEqual([])
  })

  it('en fane som allerede er skjult ved monteringen, starter ingenting', () => {
    visibility = 'hidden'
    const player = mount()
    visibility = 'visible'
    player.frameLoaded()
    expect(sent).toEqual([expect.objectContaining({ type: 'load', play: false })])
  })

  it('sender hele referansen til verten: leverandør, id og Vimeos delingsnøkkel', () => {
    const vimeo = { provider: 'vimeo', videoId: '76979871', hash: '8272103f6e' } as const
    const player = mount(true, media(vimeo))
    player.frameLoaded()
    expect(sent).toEqual([expect.objectContaining({ type: 'load', source: vimeo, play: true })])
  })

  it('sier fra når videoen er ferdig, spiller igjen, eller ikke fikk starte', () => {
    const idle: boolean[] = []
    const player = mount(true, media(), (value) => idle.push(value))
    player.frameLoaded()
    const hears = (data: unknown) => act(() => channel!.port1.onmessage!({ data }))
    for (const state of ['playing', 'paused', 'buffering', 'ended', 'playing']) hears({ type: 'state', state })
    hears({ type: 'autoplay-blocked' })
    expect(idle).toEqual([false, true, false, true])
  })

  it('pauser gjennom kanalen når fanen skjules etter oppkoblingen', () => {
    const player = mount()
    player.frameLoaded()
    setVisibility('hidden')
    expect(sent.at(-1)).toEqual({ type: 'pause' })
  })
})
