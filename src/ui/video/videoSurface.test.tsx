/**
 * Hvem som kan starte en video, og hva som skjer da (§ 26.1, 1A.2–1A.3).
 *
 * Reglene som testes: uten avspillingskapabilitet er videoen bare en lokal
 * plassholder; uten konfigurert vert tilbys bare «Åpne i YouTube/Vimeo»; spilleren
 * monteres først når seeren ber om det, i en ramme med vertens sandkasse og
 * uten avsender; en for liten flate tilbyr «Spill av større»; automatisk start
 * krever seerens tillatelse for den leverandøren og skjer én gang; og ingen ramme overlever at
 * flaten forsvinner.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { VideoMedia, VideoReference } from '../../domain/types'
import { videoMedia } from '../../domain/video'
import { VIDEO_PLAYER_PATH } from '../../video/playerOrigin'
import { PoseDrawingProvider } from '../slide/usePoseDrawing'
import { VideoPlaybackProvider, type VideoPlaybackCapability } from './VideoPlayback'
import { VideoSurface, externalPlayerNoteText } from './VideoSurface'
import { VIDEO_HOST_ALLOW, VIDEO_HOST_SANDBOX } from './VideoPlayerFrame'

const EXTERNAL_PLAYER_NOTE = externalPlayerNoteText(['youtube'], false)
const EXTERNAL_PLAYER_NOTE_WITH_AUTOPLAY = externalPlayerNoteText(['youtube'], true)
const VIMEO: VideoReference = { provider: 'vimeo', videoId: '76979871', hash: '8272103f6e' }

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ORIGIN = 'https://player.test'

function media(
  playback: Partial<VideoMedia['playback']> = {},
  source: VideoReference = { provider: 'youtube', videoId: 'M7lc1UVf-VE' },
): VideoMedia {
  const result = videoMedia(source, playback, 'Demo')
  if (!result.ok) throw new Error('ugyldig video')
  return result.value
}

function capability(overrides: Partial<VideoPlaybackCapability> = {}): VideoPlaybackCapability {
  return {
    playerOrigin: ORIGIN,
    allowedProviders: [],
    allowExternal: vi.fn(),
    activation: 'side:1',
    autoplayProviders: [],
    autoplayChoice: null,
    reportAutoplayReady: vi.fn(),
    claimAutoplay: vi.fn(() => true),
    openLarge: null,
    largeOpen: false,
    closeLarge: null,
    notify: vi.fn(),
    reportCramped: null,
    reportPlaying: vi.fn(),
    busy: false,
    ...overrides,
  }
}

let mounted: { root: Root; container: HTMLElement } | null = null
let boxSize = { width: 640, height: 360 }

beforeEach(() => {
  boxSize = { width: 640, height: 360 }
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ x: 0, y: 0, top: 0, left: 0, right: boxSize.width, bottom: boxSize.height, ...boxSize, toJSON: () => ({}) }) as DOMRect,
  )
})

afterEach(() => {
  if (mounted) {
    act(() => mounted?.root.unmount())
    mounted.container.remove()
    mounted = null
  }
  vi.restoreAllMocks()
})

function render(element: React.ReactElement): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  mounted = { root, container }
  act(() => root.render(element))
  return container
}

function rerender(element: React.ReactElement): void {
  act(() => mounted?.root.render(element))
}

const byTestId = (root: ParentNode, id: string) => root.querySelector(`[data-testid="${id}"]`)

describe('VideoSurface', () => {
  it('er bare en lokal plassholder uten avspillingskapabilitet', () => {
    const container = render(<VideoSurface video={media()} variant="zone" playKey="a" />)
    expect(byTestId(container, 'video-placeholder')).not.toBeNull()
    expect(container.querySelector('iframe, script, img, button, a')).toBeNull()
    expect(container.textContent).toContain('Demo')
  })

  it('tilbyr bare «Åpne i YouTube» når ingen avspillingsvert er satt', () => {
    const container = render(
      <VideoPlaybackProvider value={capability({ playerOrigin: null })}>
        <VideoSurface video={media({ startSeconds: 12 })} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(byTestId(container, 'video-play')).toBeNull()
    const link = byTestId(container, 'video-open-source') as HTMLAnchorElement
    expect(link.href).toBe('https://www.youtube.com/watch?v=M7lc1UVf-VE&t=12s')
    expect(link.textContent).toContain('Åpne i YouTube')
    expect(link.rel).toBe('noopener noreferrer')
    expect(link.target).toBe('_blank')
  })

  it('en Vimeo-video åpnes hos Vimeo, med delingsnøkkelen og starttiden', () => {
    const container = render(
      <VideoPlaybackProvider value={capability({ playerOrigin: null })}>
        <VideoSurface video={media({ startSeconds: 12 }, VIMEO)} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    const link = byTestId(container, 'video-open-source') as HTMLAnchorElement
    expect(link.href).toBe('https://vimeo.com/76979871/8272103f6e#t=12s')
    expect(link.textContent).toContain('Åpne i Vimeo')
    expect(container.textContent).toContain('Vimeo')
  })

  it('«Spill av» på en Vimeo-video tillater Vimeo, og sier at spilleren lastes derfra', () => {
    const allowExternal = vi.fn()
    const container = render(
      <VideoPlaybackProvider value={capability({ allowExternal })}>
        <VideoSurface video={media({}, VIMEO)} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(container.textContent).toContain('Avspilling laster Vimeo-spilleren fra Vimeo.')
    act(() => (byTestId(container, 'video-play') as HTMLButtonElement).click())
    expect(allowExternal).toHaveBeenCalledWith('vimeo')
    expect(container.querySelector('iframe')).not.toBeNull()
  })

  it('en tillatelse for YouTube starter ingen Vimeo-video av seg selv', () => {
    const reportAutoplayReady = vi.fn()
    const container = render(
      <VideoPlaybackProvider
        value={capability({ allowedProviders: ['youtube'], autoplayChoice: 'a', reportAutoplayReady })}
      >
        <VideoSurface video={media({ autoplay: true }, VIMEO)} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(reportAutoplayReady).not.toHaveBeenCalledWith('a', 'ready')
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.textContent).toContain('Avspilling laster Vimeo-spilleren fra Vimeo.')
  })

  it('monterer spilleren først når seeren trykker «Spill av», i en isolert ramme', () => {
    const allowExternal = vi.fn()
    const container = render(
      <VideoPlaybackProvider value={capability({ allowExternal })}>
        <VideoSurface video={media()} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.textContent).toContain('Avspilling laster YouTube-spilleren fra YouTube.')
    act(() => (byTestId(container, 'video-play') as HTMLButtonElement).click())
    expect(allowExternal).toHaveBeenCalledExactlyOnceWith('youtube')
    const frame = container.querySelector('iframe') as HTMLIFrameElement
    expect(frame.src).toBe(`${ORIGIN}${VIDEO_PLAYER_PATH}`)
    expect(frame.getAttribute('sandbox')).toBe(VIDEO_HOST_SANDBOX)
    expect(frame.getAttribute('allow')).toBe(VIDEO_HOST_ALLOW)
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(frame.getAttribute('sandbox')).not.toContain('allow-top-navigation')
    // Ingenting legges over den aktive spilleren.
    expect(byTestId(container, 'video-placeholder')).toBeNull()
  })

  it('river ned spilleren når flaten forsvinner', () => {
    const container = render(
      <VideoPlaybackProvider value={capability()}>
        <VideoSurface video={media()} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    act(() => (byTestId(container, 'video-play') as HTMLButtonElement).click())
    expect(container.querySelector('iframe')).not.toBeNull()
    rerender(<VideoPlaybackProvider value={capability()}>{null}</VideoPlaybackProvider>)
    expect(container.querySelector('iframe')).toBeNull()
  })

  it('tilbyr «Spill av større» der det ikke er plass, og monterer ingen spiller', () => {
    boxSize = { width: 180, height: 120 }
    const openLarge = vi.fn()
    const video = media()
    const container = render(
      <VideoPlaybackProvider value={capability({ openLarge })}>
        <VideoSurface video={video} variant="zone" playKey="sone-1" />
      </VideoPlaybackProvider>,
    )
    expect(byTestId(container, 'video-play')).toBeNull()
    act(() => (byTestId(container, 'video-play-large') as HTMLButtonElement).click())
    expect(openLarge).toHaveBeenCalledWith(video, 'sone-1')
    expect(container.querySelector('iframe')).toBeNull()
  })

  it('avslutter en spiller som ikke lenger har plass', () => {
    const container = render(
      <VideoPlaybackProvider value={capability()}>
        <VideoSurface video={media()} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    act(() => (byTestId(container, 'video-play') as HTMLButtonElement).click())
    expect(container.querySelector('iframe')).not.toBeNull()
    boxSize = { width: 150, height: 150 }
    act(() => window.dispatchEvent(new Event('resize')))
    expect(container.querySelector('iframe')).toBeNull()
    expect(byTestId(container, 'video-message')?.textContent).toBe('Videoen har ikke plass til å spilles av her.')
  })

  it('melder seg klar til automatisk start bare med seerens tillatelse, og starter bare når den er valgt', () => {
    const claimAutoplay = vi.fn(() => true)
    const reportAutoplayReady = vi.fn()
    const video = media({ autoplay: true })
    const notAllowed = render(
      <VideoPlaybackProvider value={capability({ claimAutoplay, reportAutoplayReady })}>
        <VideoSurface video={video} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(reportAutoplayReady).not.toHaveBeenCalledWith('a', 'ready')
    expect(notAllowed.querySelector('iframe')).toBeNull()

    // Tillatt og klar, men en annen video er valgt: ingenting starter her.
    rerender(
      <VideoPlaybackProvider
        value={capability({ autoplayChoice: 'b', claimAutoplay, reportAutoplayReady, allowedProviders: ['youtube'] })}
      >
        <VideoSurface video={video} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(reportAutoplayReady).toHaveBeenLastCalledWith('a', 'ready')
    expect(claimAutoplay).not.toHaveBeenCalled()
    expect(notAllowed.querySelector('iframe')).toBeNull()

    rerender(
      <VideoPlaybackProvider
        value={capability({ autoplayChoice: 'a', claimAutoplay, reportAutoplayReady, allowedProviders: ['youtube'] })}
      >
        <VideoSurface video={video} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(claimAutoplay).toHaveBeenCalledWith('a')
    expect(notAllowed.querySelector('iframe')).not.toBeNull()
  })

  it('en video som er skjult i nøkkelbildet, starter ikke, og en som spiller, avsluttes', () => {
    const video = media({ autoplay: true })
    const reportAutoplayReady = vi.fn()
    const claimAutoplay = vi.fn(() => true)
    const reportCramped = vi.fn()
    const shown = (hidden: boolean) => (
      <PoseDrawingProvider
        value={{ pose: new Map(), titleRealigned: false, resolved: new Map([['a', { opacity: hidden ? 0 : 1, x: 0, y: 0, hidden }]]), box: () => null, part: () => ({}) }}
      >
        <VideoPlaybackProvider
          value={capability({ allowedProviders: ['youtube'], autoplayChoice: 'a', reportAutoplayReady, claimAutoplay, reportCramped })}
        >
          <VideoSurface video={video} variant="zone" playKey="a" />
        </VideoPlaybackProvider>
      </PoseDrawingProvider>
    )
    const container = render(shown(true))
    expect(reportAutoplayReady).not.toHaveBeenCalledWith('a', 'ready')
    expect(claimAutoplay).not.toHaveBeenCalled()
    expect(container.querySelector('iframe')).toBeNull()
    // Knappene utenfor sonen hører til en video publikum ser.
    boxSize = { width: 120, height: 60 }
    rerender(shown(true))
    expect(reportCramped).not.toHaveBeenCalledWith('a', video)
    boxSize = { width: 640, height: 360 }

    rerender(shown(false))
    expect(claimAutoplay).toHaveBeenCalledOnce()
    expect(container.querySelector('iframe')).not.toBeNull()

    rerender(shown(true))
    expect(container.querySelector('iframe')).toBeNull()
  })

  it('lukker den store visningen av en video som blir skjult i nøkkelbildet', () => {
    const closeLarge = vi.fn()
    const shown = (hidden: boolean) => (
      <PoseDrawingProvider
        value={{ pose: new Map(), titleRealigned: false, resolved: new Map([['a', { opacity: hidden ? 0 : 1, x: 0, y: 0, hidden }]]), box: () => null, part: () => ({}) }}
      >
        <VideoPlaybackProvider value={capability({ largeOpen: true, closeLarge })}>
          <VideoSurface video={media()} variant="zone" playKey="a" />
        </VideoPlaybackProvider>
      </PoseDrawingProvider>
    )
    render(shown(false))
    expect(closeLarge).not.toHaveBeenCalled()
    rerender(shown(true))
    expect(closeLarge).toHaveBeenCalledWith('a')
  })

  it('er «ennå ikke målt» til synligheten er kjent, så en senere video ikke tar plassen', () => {
    let report: ((entries: Array<{ intersectionRatio: number }>) => void) | null = null
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: Array<{ intersectionRatio: number }>) => void) {
          report = callback
        }
        observe() {}
        disconnect() {}
      },
    )
    const reportAutoplayReady = vi.fn()
    const video = media({ autoplay: true })
    render(
      <VideoPlaybackProvider value={capability({ reportAutoplayReady, allowedProviders: ['youtube'] })}>
        <VideoSurface video={video} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(reportAutoplayReady).toHaveBeenLastCalledWith('a', 'unknown')
    act(() => report?.([{ intersectionRatio: 0.2 }]))
    expect(reportAutoplayReady).toHaveBeenLastCalledWith('a', 'not-ready')
    act(() => report?.([{ intersectionRatio: 0.8 }]))
    expect(reportAutoplayReady).toHaveBeenLastCalledWith('a', 'ready')
    vi.unstubAllGlobals()
  })

  it('en video uten plass melder seg ikke klar, men flytter knappene ut av sonen', () => {
    boxSize = { width: 150, height: 150 }
    const reportAutoplayReady = vi.fn()
    const reportCramped = vi.fn()
    const video = media({ autoplay: true })
    const container = render(
      <VideoPlaybackProvider value={capability({ reportAutoplayReady, reportCramped, allowedProviders: ['youtube'] })}>
        <VideoSurface video={video} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(reportAutoplayReady).toHaveBeenLastCalledWith('a', 'not-ready')
    expect(reportCramped).toHaveBeenLastCalledWith('a', video)
    expect(container.querySelector('button, a')).toBeNull()
    expect(byTestId(container, 'video-surface')?.hasAttribute('data-cramped')).toBe(true)

    // Med plass igjen står knappene i sonen.
    boxSize = { width: 640, height: 360 }
    act(() => window.dispatchEvent(new Event('resize')))
    expect(reportCramped).toHaveBeenLastCalledWith('a', null)
    expect(byTestId(container, 'video-play')).not.toBeNull()
  })

  it('en statisk plassholder måler ingenting', () => {
    const interval = vi.spyOn(window, 'setInterval')
    const listen = vi.spyOn(window, 'addEventListener')
    render(<VideoSurface video={media()} variant="zone" playKey="a" />)
    expect(interval).not.toHaveBeenCalled()
    expect(listen).not.toHaveBeenCalledWith('resize', expect.anything())
  })

  it('sier at tillatelsen også gjelder automatisk start når visningen har slike videoer', () => {
    const plain = render(
      <VideoPlaybackProvider value={capability()}>
        <VideoSurface video={media()} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(plain.textContent).toContain(EXTERNAL_PLAYER_NOTE)
    expect(plain.textContent).not.toContain(EXTERNAL_PLAYER_NOTE_WITH_AUTOPLAY)
    rerender(
      <VideoPlaybackProvider value={capability({ autoplayProviders: ['youtube'] })}>
        <VideoSurface video={media()} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(plain.textContent).toContain(EXTERNAL_PLAYER_NOTE_WITH_AUTOPLAY)
  })

  it('stanser spillerne på siden mens den store visningen er åpen', () => {
    const container = render(
      <VideoPlaybackProvider value={capability()}>
        <VideoSurface video={media()} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    act(() => (byTestId(container, 'video-play') as HTMLButtonElement).click())
    rerender(
      <VideoPlaybackProvider value={capability({ largeOpen: true })}>
        <VideoSurface video={media()} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(container.querySelector('iframe')).toBeNull()
  })
})

describe('VideoSurface med Google Drive', () => {
  const DRIVE: VideoReference = {
    provider: 'google-drive',
    fileId: '1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu',
    resourceKey: '0-AbCdEfGhIjKlMnOpQrStUv',
  }
  let phone = false
  let visibility: DocumentVisibilityState = 'visible'

  beforeEach(() => {
    phone = false
    visibility = 'visible'
    // jsdom har ingen matchMedia; Slaids spør bare om pekeren.
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' && phone }) as MediaQueryList)
    vi.spyOn(window.screen, 'width', 'get').mockImplementation(() => (phone ? 412 : 1920))
    vi.spyOn(window.screen, 'height', 'get').mockImplementation(() => (phone ? 915 : 1080))
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  })
  afterEach(() => vi.unstubAllGlobals())

  function drive(overrides: Partial<VideoPlaybackCapability> = {}) {
    return render(
      <VideoPlaybackProvider value={capability(overrides)}>
        <VideoSurface video={media({}, DRIVE)} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
  }

  it('monterer Drives egen spiller etter «Spill av», uten avspillingsverten, med smal sandkasse og uten avsender', () => {
    const allowExternal = vi.fn()
    const container = drive({ playerOrigin: null, allowExternal })
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.textContent).toContain(externalPlayerNoteText(['google-drive'], false))
    act(() => (byTestId(container, 'video-play') as HTMLButtonElement).click())
    expect(allowExternal).toHaveBeenCalledWith('google-drive')
    const frame = container.querySelector('iframe') as HTMLIFrameElement
    expect(frame.src).toBe(
      'https://drive.google.com/file/d/1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu/preview?resourcekey=0-AbCdEfGhIjKlMnOpQrStUv',
    )
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin')
    expect(frame.getAttribute('allow')).toBe('fullscreen')
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(frame.hasAttribute('allowfullscreen')).toBe(true)
  })

  it('har en reservevei under spilleren: «Lukk spilleren» gir plassholderen tilbake, og kilden kan åpnes', () => {
    const container = drive()
    act(() => (byTestId(container, 'video-play') as HTMLButtonElement).click())
    const bar = container.querySelector('.video-drive__bar') as HTMLElement
    // Knappene står i linjen under rammen, ikke inne i eller oppå den.
    expect(bar.previousElementSibling?.tagName).toBe('IFRAME')
    const open = byTestId(bar, 'video-drive-open') as HTMLAnchorElement
    expect(open.textContent).toContain('Åpne i Google Drive')
    expect(open.href).toContain('/view?resourcekey=')
    expect(open.rel).toBe('noopener noreferrer')
    act(() => (byTestId(bar, 'video-drive-close') as HTMLButtonElement).click())
    expect(container.querySelector('iframe')).toBeNull()
    expect(byTestId(container, 'video-play')).not.toBeNull()
  })

  it('fjerner rammen når fanen skjules, for Drive kan ikke pauses', () => {
    const container = drive()
    act(() => (byTestId(container, 'video-play') as HTMLButtonElement).click())
    expect(container.querySelector('iframe')).not.toBeNull()
    visibility = 'hidden'
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(container.querySelector('iframe')).toBeNull()
    expect(byTestId(container, 'video-placeholder')).not.toBeNull()
  })

  it('trenger en større flate enn YouTube', () => {
    // Plass til YouTube, men ikke til Drives spiller med linjen under.
    boxSize = { width: 400, height: 320 }
    const container = drive({ openLarge: vi.fn() })
    expect(byTestId(container, 'video-play')).toBeNull()
    expect(byTestId(container, 'video-play-large')).not.toBeNull()
  })

  it('på telefon tilbys bare «Åpne i Google Drive», med en forklaring', () => {
    phone = true
    const container = drive({ openLarge: vi.fn() })
    expect(byTestId(container, 'video-play')).toBeNull()
    expect(byTestId(container, 'video-play-large')).toBeNull()
    const link = byTestId(container, 'video-open-source') as HTMLAnchorElement
    expect(link.textContent).toContain('Åpne i Google Drive')
    expect(link.href).toBe(
      'https://drive.google.com/file/d/1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu/view?resourcekey=0-AbCdEfGhIjKlMnOpQrStUv',
    )
    expect(byTestId(container, 'video-message')?.textContent).toContain('På telefon åpnes den i Google Drive')
  })
})
