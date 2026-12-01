/**
 * Én dialog for video, både ny videoslide og video i en sone (§ 26.1, 1A.2 og
 * 1B).
 *
 * Forfatteren limer inn en lenke fra YouTube eller Vimeo – leverandøren finnes
 * ut fra lenken – og kan gi en etikett, start- og sluttid, og velge automatisk
 * start og start uten lyd. Valgene er de samme for alle leverandører. Lenken
 * tolkes lokalt – ingenting sendes til leverandøren for å lagre, gjenåpne eller
 * kopiere en video. Feil vises ved feltet de gjelder.
 *
 * Forhåndsvisningen er lokal til seeren trykker «Spill av» i den. Da lastes
 * leverandørens spiller i den isolerte verten, uten automatisk start. Når
 * lenken eller valgene endres, eller dialogen lukkes, rives den gamle spilleren
 * ned.
 *
 * «Sett inn» eller «Lagre» er én endring i dekket; «Avbryt» endrer ingenting.
 * Avviser kommandoen endringen, står dialogen åpen og grunnen vises som
 * varsel, som for de andre dialogene.
 */

import { useId, useState, type ReactElement } from 'react'
import { describeError } from '../../domain/result'
import type { VideoMedia, VideoProvider } from '../../domain/types'
import {
  VIDEO_PROVIDERS,
  VIDEO_PROVIDER_LABELS,
  defaultVideoLabel,
  formatTimecode,
  parseTimecode,
  parseVideoLink,
  providerList,
  sameVideoSource,
  videoHasAccessKey,
  videoLabelRefusal,
  videoMedia,
  videoSourceKey,
  videoSourceUrl,
  VIDEO_LABEL_MAX_LENGTH,
} from '../../domain/video'
import { videoPlayerOrigin } from '../../video/playerOrigin'
import { Modal } from '../components/Modal'
import { usePlaybackCapability } from '../video/usePlaybackCapability'
import { VideoPlaybackProvider } from '../video/VideoPlayback'
import { VideoSurface } from '../video/VideoSurface'
import { useTypedSubstitution } from './useTypedSubstitution'

/**
 * Når «Start automatisk» virker. Seerens «Spill av» gjelder bare leverandøren
 * den ble gitt for, så teksten nevner den når lenken er kjent.
 */
export function videoAutoplayNote(provider: VideoProvider | null): string {
  const from = provider ? ` fra ${VIDEO_PROVIDER_LABELS[provider]}` : ' fra samme leverandør'
  return `Videoen starter av seg selv i presentasjonen bare når seeren allerede har trykket «Spill av» på en video${from} tidligere i samme visning, og bare for den første slike videoen på hver side.`
}

/**
 * Hva sluttiden betyr hos denne leverandøren. YouTube stopper selv ved
 * sluttiden, men lar seeren spole forbi den. Hos Vimeo pauser Slaids'
 * avspillingsvert videoen når spilleren melder at den har nådd sluttiden; det
 * skjer omtrent fire ganger i sekundet, så stoppet er omtrentlig.
 */
export function videoEndNote(provider: VideoProvider): string {
  return provider === 'youtube'
    ? 'Avspillingen stopper ved sluttiden, men seeren kan spole forbi den med YouTubes egne kontroller.'
    : `Slaids stopper avspillingen ved sluttiden, med noen tideler sekund slingring, også om seeren spoler forbi den med ${VIDEO_PROVIDER_LABELS[provider]}s egne kontroller.`
}

/**
 * Hva som deles når videoen har en egen tilgangsnøkkel (en unotert Vimeo-video).
 * Nøkkelen må følge med for at seerne skal kunne spille videoen, så den
 * lagres i presentasjonen og kan leses av alle som får den.
 */
export function videoAccessKeyNote(provider: VideoProvider): string {
  const name = VIDEO_PROVIDER_LABELS[provider]
  return `Dette er en unotert ${name}-video. Delingsnøkkelen i lenken lagres i presentasjonen, så seerne kan spille den av. Alle som får presentasjonen – via en delingslenke eller som eksportert fil – kan derfor finne lenken og åpne videoen hos ${name}, også etter at delingslenken i Slaids er slått av.`
}

/**
 * At lenken er gyldig, og hvem som avgjør om den kan spilles. For Vimeo også
 * hvilket nettsted en video med begrenset innebygging må tillate: vertens, der
 * spilleren faktisk lastes.
 */
export function videoAvailabilityNote(provider: VideoProvider, playerOrigin: string | null = videoPlayerOrigin()): string {
  const name = VIDEO_PROVIDER_LABELS[provider]
  const base = `Lenken er gyldig. Om videoen kan spilles av utenfor ${name}, bestemmer den som la den ut – det ser du først når den spilles.`
  if (provider !== 'vimeo' || !playerOrigin) return base
  return `${base} Er innebygging hos Vimeo begrenset til bestemte nettsteder, må ${new URL(playerOrigin).host} stå på listen.`
}

const LINK_HINT = `Lim inn lenken til én video – fra adressefeltet eller «Del» hos ${providerList(VIDEO_PROVIDERS, 'eller')}.`

const TIME_FORMAT_MESSAGE = 'Skriv tiden som 75, 1:15 eller 1:02:03.'

interface Draft {
  link: string
  label: string
  start: string
  end: string
  autoplay: boolean
  muted: boolean
}

function draftOf(video: VideoMedia | null): Draft {
  return {
    link: video ? videoSourceUrl(video.source) : '',
    label: video?.label ?? '',
    start: video && video.playback.startSeconds > 0 ? formatTimecode(video.playback.startSeconds) : '',
    end: video && video.playback.endSeconds !== null ? formatTimecode(video.playback.endSeconds) : '',
    autoplay: video?.playback.autoplay ?? false,
    muted: video?.playback.muted ?? false,
  }
}

/** Et tidsfelt: tomt er «ikke satt», ellers en tid eller en feil. */
function readTime(text: string): { seconds: number | null; error: string | null } {
  if (text.trim() === '') return { seconds: null, error: null }
  const seconds = parseTimecode(text.trim())
  return seconds === null ? { seconds: null, error: TIME_FORMAT_MESSAGE } : { seconds, error: null }
}

interface Checked {
  video: VideoMedia | null
  errors: Partial<Record<'link' | 'label' | 'start' | 'end', string>>
}

/** Hele utkastet kontrollert felt for felt, og videoen det gir når alt er i orden. */
function checkDraft(draft: Draft): Checked {
  const errors: Checked['errors'] = {}
  const link = parseVideoLink(draft.link)
  if (!link.ok) errors.link = describeError(link.error)
  const labelRefusal = videoLabelRefusal(draft.label.trim())
  if (labelRefusal) errors.label = describeError(labelRefusal.error)
  const start = readTime(draft.start)
  const end = readTime(draft.end)
  if (start.error) errors.start = start.error
  if (end.error) errors.end = end.error
  if (!errors.start && !errors.end && end.seconds !== null && end.seconds <= (start.seconds ?? 0)) {
    errors.end = 'Sluttiden må være etter starttiden.'
  }
  if (!link.ok || Object.keys(errors).length > 0) return { video: null, errors }
  const built = videoMedia(
    link.value.source,
    {
      startSeconds: start.seconds ?? 0,
      endSeconds: end.seconds,
      autoplay: draft.autoplay,
      muted: draft.muted,
    },
    draft.label,
  )
  return built.ok ? { video: built.value, errors } : { video: null, errors: { link: describeError(built.error) } }
}

export function VideoDialog({
  open,
  onOpenChange,
  title,
  description,
  initial,
  submitLabel,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  /** Videoen som endres, eller `null` for en ny. */
  initial: VideoMedia | null
  submitLabel: string
  /** `true` når videoen ble lagret; en avvisning holder dialogen åpen. */
  onSubmit: (video: VideoMedia) => boolean
}) {
  const formId = useId()
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      testId="video-dialog"
      width={560}
      footer={
        <>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            Avbryt
          </button>
          <button type="submit" form={formId} className="btn btn--primary" data-testid="video-submit">
            {submitLabel}
          </button>
        </>
      }
    >
      {/* Montert bare mens dialogen er åpen: et nytt åpne starter fra det lagrede. */}
      {open && (
        <VideoForm
          id={formId}
          initial={initial}
          onSubmit={(video) => {
            if (onSubmit(video)) onOpenChange(false)
          }}
        />
      )}
    </Modal>
  )
}

function VideoForm({
  id,
  initial,
  onSubmit,
}: {
  id: string
  initial: VideoMedia | null
  onSubmit: (video: VideoMedia) => void
}) {
  const ids = useId()
  const [draft, setDraft] = useState<Draft>(() => draftOf(initial))
  const [attempted, setAttempted] = useState(false)
  // Beskjeder fra forhåndsvisningens spiller står under den, i dialogen.
  const [previewNotice, setPreviewNotice] = useState<string | null>(null)
  const capability = usePlaybackCapability({ activation: null, notify: setPreviewNotice })
  const set = <K extends keyof Draft>(key: K, value: Draft[K]): void => {
    setDraft((current) => ({ ...current, [key]: value }))
  }
  const typedLabel = useTypedSubstitution((value) => set('label', value))

  /** En ny lenke fyller tidene den selv oppgir; ellers står feltene som de er. */
  const changeLink = (text: string): void => {
    setDraft((current) => {
      const next = { ...current, link: text }
      const parsed = parseVideoLink(text)
      if (!parsed.ok) return next
      const previous = parseVideoLink(current.link)
      const otherVideo = !previous.ok || !sameVideoSource(previous.value.source, parsed.value.source)
      const { startSeconds, endSeconds } = parsed.value.times
      if (startSeconds !== undefined) next.start = formatTimecode(startSeconds)
      else if (otherVideo) next.start = ''
      if (endSeconds !== undefined) next.end = formatTimecode(endSeconds)
      else if (otherVideo) next.end = ''
      return next
    })
  }

  const checked = checkDraft(draft)
  const provider = checked.video?.source.provider ?? null
  const shown = (field: keyof Checked['errors']): string | null => {
    const error = checked.errors[field]
    if (!error) return null
    // Et tomt lenkefelt er ingen feil før forfatteren har prøvd å lagre.
    if (field === 'link' && draft.link.trim() === '' && !attempted) return null
    return error
  }

  const submit = (): void => {
    setAttempted(true)
    if (!checked.video) return
    onSubmit(checked.video)
  }

  const field = (
    name: 'link' | 'label' | 'start' | 'end',
    label: string,
    input: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string; className: string }) => ReactElement,
    hint?: string | null,
  ) => {
    const id = `${ids}-${name}`
    const error = shown(name)
    const described = error ? `${id}-error` : hint ? `${id}-hint` : undefined
    return (
      <div className="field">
        <label htmlFor={id}>{label}</label>
        {input({
          id,
          'aria-invalid': error !== null,
          'aria-describedby': described,
          className: error ? 'input input--invalid' : 'input',
        })}
        {error ? (
          <p className="error-text" id={`${id}-error`} data-testid={`video-${name}-error`}>
            {error}
          </p>
        ) : hint ? (
          <p className="hint" id={`${id}-hint`}>
            {hint}
          </p>
        ) : null}
      </div>
    )
  }

  const previewKey = checked.video
    ? `${videoSourceKey(checked.video.source)}:${checked.video.playback.startSeconds}:${checked.video.playback.endSeconds}:${checked.video.playback.muted}`
    : null
  // En beskjed gjelder spilleren den kom fra; en annen video starter blankt.
  const [noticeFor, setNoticeFor] = useState(previewKey)
  if (noticeFor !== previewKey) {
    setNoticeFor(previewKey)
    setPreviewNotice(null)
  }

  return (
    <form
      id={id}
      className="video-dialog"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {field(
        'link',
        `Lenke til video fra ${providerList(VIDEO_PROVIDERS, 'eller')}`,
        (props) => (
          <input
            {...props}
            value={draft.link}
            autoFocus
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://www.youtube.com/watch?v=… eller https://vimeo.com/…"
            data-testid="video-link-input"
            onChange={(event) => changeLink(event.currentTarget.value)}
          />
        ),
        provider ? videoAvailabilityNote(provider) : LINK_HINT,
      )}
      {field(
        'label',
        'Etikett (valgfri)',
        (props) => (
          <input
            {...props}
            value={draft.label}
            maxLength={VIDEO_LABEL_MAX_LENGTH * 2}
            placeholder={defaultVideoLabel(provider ?? 'youtube')}
            data-testid="video-label-input"
            onChange={typedLabel.onChange}
          />
        ),
        'Vises på plassholderen før videoen spilles.',
      )}
      <div className="video-dialog__times">
        {field('start', 'Start', (props) => (
          <input
            {...props}
            value={draft.start}
            inputMode="numeric"
            placeholder="0:00"
            data-testid="video-start-input"
            onChange={(event) => set('start', event.currentTarget.value)}
          />
        ))}
        {field('end', 'Slutt (valgfri)', (props) => (
          <input
            {...props}
            value={draft.end}
            inputMode="numeric"
            placeholder="Slutten"
            data-testid="video-end-input"
            onChange={(event) => set('end', event.currentTarget.value)}
          />
        ))}
      </div>
      {checked.video && videoHasAccessKey(checked.video.source) && (
        <p className="hint" data-testid="video-access-key-note">
          {videoAccessKeyNote(checked.video.source.provider)}
        </p>
      )}
      {draft.end.trim() !== '' && <p className="hint">{videoEndNote(provider ?? 'youtube')}</p>}
      <label className="user-settings-option">
        <input
          type="checkbox"
          checked={draft.muted}
          data-testid="video-muted-input"
          onChange={(event) => set('muted', event.currentTarget.checked)}
        />
        Start uten lyd
      </label>
      <label className="user-settings-option">
        <input
          type="checkbox"
          checked={draft.autoplay}
          data-testid="video-autoplay-input"
          onChange={(event) => set('autoplay', event.currentTarget.checked)}
        />
        Start automatisk
      </label>
      <p className="hint">{videoAutoplayNote(provider)}</p>

      <div className="field">
        <span className="field__label">Forhåndsvisning</span>
        <div className="video-dialog__preview" data-testid="video-preview">
          <VideoPlaybackProvider value={capability}>
            <VideoSurface key={previewKey ?? 'empty'} video={checked.video} variant="zone" playKey="preview" />
          </VideoPlaybackProvider>
        </div>
        {previewNotice && (
          <p className="hint video-dialog__notice" role="status" data-testid="video-preview-notice">
            {previewNotice}
          </p>
        )}
      </div>

    </form>
  )
}
