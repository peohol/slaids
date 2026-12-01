/**
 * Videodialogen (§ 26.1, 1A.2).
 *
 * Reglene som testes: lenken tolkes lokalt og feil vises ved feltet de gjelder;
 * tider fra lenken fylles inn i feltene, og feltene er det som lagres;
 * «Sett inn» gir én ferdig video, «Avbryt» gir ingenting; en eksisterende video
 * åpnes med den rene lenken og sine valg; og forhåndsvisningen er lokal til
 * seeren selv starter den.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { VideoMedia } from '../../domain/types'
import { videoMedia } from '../../domain/video'
import { VideoDialog } from './VideoDialog'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ID = 'M7lc1UVf-VE'
let mounted: { root: Root; container: HTMLElement } | null = null

afterEach(() => {
  if (mounted) {
    act(() => mounted?.root.unmount())
    mounted.container.remove()
    mounted = null
  }
})

function open(initial: VideoMedia | null, onSubmit = vi.fn(() => true), onOpenChange = vi.fn()) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  mounted = { root, container }
  act(() =>
    root.render(
      <VideoDialog
        open
        onOpenChange={onOpenChange}
        title="Ny videoslide"
        initial={initial}
        submitLabel="Sett inn"
        onSubmit={onSubmit}
      />,
    ),
  )
  return { onSubmit, onOpenChange }
}

const byTestId = (id: string) => document.querySelector(`[data-testid="${id}"]`)

function type(id: string, value: string): void {
  const input = byTestId(id) as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  act(() => {
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function submit(): void {
  act(() => (byTestId('video-submit') as HTMLButtonElement).click())
}

describe('VideoDialog', () => {
  it('lagrer en video fra en lenke, med tidene fra lenken fylt inn', () => {
    const { onSubmit, onOpenChange } = open(null)
    type('video-link-input', `https://youtu.be/${ID}?t=75`)
    expect((byTestId('video-start-input') as HTMLInputElement).value).toBe('1:15')
    type('video-label-input', '  Demo  ')
    act(() => (byTestId('video-muted-input') as HTMLInputElement).click())
    submit()
    expect(onSubmit).toHaveBeenCalledWith({
      source: { provider: 'youtube', videoId: ID },
      playback: { startSeconds: 75, endSeconds: null, autoplay: false, muted: true },
      label: 'Demo',
    })
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('viser feil ved feltet og lagrer ingenting', () => {
    const { onSubmit } = open(null)
    submit()
    expect(byTestId('video-link-error')?.textContent).toBe('Lim inn en lenke til en video fra YouTube, Vimeo eller Google Drive.')
    type('video-link-input', 'https://www.youtube.com/playlist?list=PL123')
    expect(byTestId('video-link-error')).not.toBeNull()
    type('video-link-input', `https://www.youtube.com/watch?v=${ID}`)
    expect(byTestId('video-link-error')).toBeNull()
    type('video-start-input', '1:30')
    type('video-end-input', '1:00')
    expect(byTestId('video-end-error')?.textContent).toBe('Sluttiden må være etter starttiden.')
    type('video-end-input', 'snart')
    expect(byTestId('video-end-error')?.textContent).toContain('1:15')
    submit()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('åpner en eksisterende video med den rene lenken og valgene', () => {
    const media = videoMedia(
      { provider: 'youtube', videoId: ID },
      { startSeconds: 3723, endSeconds: 3800, autoplay: true },
      'Klipp',
    )
    if (!media.ok) throw new Error('ugyldig video')
    const { onSubmit } = open(media.value)
    expect((byTestId('video-link-input') as HTMLInputElement).value).toBe(`https://www.youtube.com/watch?v=${ID}`)
    expect((byTestId('video-start-input') as HTMLInputElement).value).toBe('1:02:03')
    expect((byTestId('video-end-input') as HTMLInputElement).value).toBe('1:03:20')
    expect((byTestId('video-autoplay-input') as HTMLInputElement).checked).toBe(true)
    submit()
    expect(onSubmit).toHaveBeenCalledWith(media.value)
  })

  it('beholder ikke tider fra en annen video når lenken byttes', () => {
    open(null)
    type('video-link-input', `https://youtu.be/${ID}?t=30`)
    expect((byTestId('video-start-input') as HTMLInputElement).value).toBe('0:30')
    type('video-link-input', 'https://youtu.be/dQw4w9WgXcQ')
    expect((byTestId('video-start-input') as HTMLInputElement).value).toBe('')
  })

  it('forhåndsviser lokalt, uten YouTube, til noen trykker «Spill av»', () => {
    open(null)
    type('video-link-input', `https://youtu.be/${ID}`)
    const preview = byTestId('video-preview') as HTMLElement
    expect(preview.querySelector('[data-testid="video-placeholder"]')).not.toBeNull()
    expect(preview.querySelector('iframe')).toBeNull()
  })

  it('fyller inn start og slutt fra en delt Vimeo-utsnittslenke, og sier hva en unotert video deler', () => {
    const { onSubmit } = open(null)
    type('video-link-input', 'https://vimeo.com/76979871/8272103f6e#t=1m30s&end=3m10s&share=copy')
    expect((byTestId('video-start-input') as HTMLInputElement).value).toBe('1:30')
    expect((byTestId('video-end-input') as HTMLInputElement).value).toBe('3:10')
    const note = byTestId('video-access-key-note')?.textContent ?? ''
    expect(note).toContain('unotert Vimeo-video')
    expect(note).toContain('også etter at delingslenken i Slaids er slått av')
    // Autoplay-teksten sier at tillatelsen gjelder samme leverandør.
    expect(document.body.textContent).toContain('«Spill av» på en video fra Vimeo')
    submit()
    expect(onSubmit).toHaveBeenCalledWith({
      source: { provider: 'vimeo', videoId: '76979871', hash: '8272103f6e' },
      playback: { startSeconds: 90, endSeconds: 190, autoplay: false, muted: false },
    })
  })

  it('viser ikke delingsnøkkel-teksten for en offentlig video', () => {
    open(null)
    type('video-link-input', 'https://vimeo.com/76979871#t=1m42s&share=copy')
    expect((byTestId('video-start-input') as HTMLInputElement).value).toBe('1:42')
    expect(byTestId('video-access-key-note')).toBeNull()
  })

  it('viser feil for en Vimeo-lenke med motstridende tider', () => {
    open(null)
    type('video-link-input', 'https://vimeo.com/76979871#t=3m&end=1m&share=copy')
    expect(byTestId('video-link-error')?.textContent).toContain('etter starttiden')
  })

  it.each([
    ['uten delingsnøkkel', 'https://drive.google.com/file/d/1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu/view?usp=sharing', false],
    [
      'med delingsnøkkel',
      'https://drive.google.com/file/d/1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu/view?resourcekey=0-AbCdEfGhIjKlMnOpQrStUv',
      true,
    ],
  ])('sier hva en Drive-lenke %s deler, og skjuler valgene Drive ikke støtter', (_name, link, key) => {
    const { onSubmit } = open(null)
    type('video-link-input', link)
    const note = byTestId('video-access-key-note')?.textContent ?? ''
    expect(note).toContain('«Alle med linken»')
    expect(note).toContain('også etter at delingslenken i Slaids er slått av')
    expect(note).toContain('Slaids endrer ikke delingen i Google Drive')
    expect(note.includes('med delingsnøkkelen')).toBe(key)
    expect(byTestId('video-start-input')).toBeNull()
    expect(byTestId('video-autoplay-input')).toBeNull()
    expect(byTestId('video-fixed-playback-note')?.textContent).toContain('kan ikke velges for Google Drive')
    submit()
    expect(onSubmit).toHaveBeenCalledWith({
      source: {
        provider: 'google-drive',
        fileId: '1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu',
        ...(key ? { resourceKey: '0-AbCdEfGhIjKlMnOpQrStUv' } : {}),
      },
      playback: { startSeconds: 0, endSeconds: null, autoplay: false, muted: false },
    })
  })
})
