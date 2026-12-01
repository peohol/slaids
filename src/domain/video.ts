/**
 * Video: hvilke lenker Slaids godtar, og hva som lagres av dem
 * (IMPLEMENTATION_PLAN.md § 26.1, etappe 1A, 1B og 3).
 *
 * Én dør for alle veier en video kommer inn – dialogen i editoren, import,
 * delte snapshots og agentens REST/MCP-operasjoner – så hva Slaids godtar ikke
 * avhenger av hvem som spør. Alt her er ren tekstbehandling uten nettverk:
 * modulen kontakter aldri leverandøren, følger ingen omdirigeringer og sier
 * ingenting om at en video faktisk kan spilles av. «Gyldig» betyr bare at
 * referansen er en velformet id hos en kjent leverandør.
 *
 * Leverandøren finnes ut fra lenken: hver leverandør eier et fast sett av
 * vertsnavn (`youtube.ts`, `vimeo.ts`, `googleDrive.ts`), og alt annet avvises.
 * Det som lagres er leverandør + id (+ Vimeos eller Drives delingsnøkkel) +
 * avspillingsvalg. En leverandør som Slaids ikke kan styre (Google Drive), har
 * alltid standardvalgene. Adressene som brukes til avspilling og «Åpne i …» bygges
 * herfra på stedet, aldri fra noe brukeren limte inn, så en lagret referanse
 * ikke kan peke noe annet sted.
 */

import { googleDriveRules } from './googleDrive'
import { ok, type Refusal, type Result } from './result'
import type { HostVideoReference, VideoMedia, VideoPlayback, VideoProvider, VideoReference } from './types'
import { vimeoRules } from './vimeo'
import {
  MAX_VIDEO_SECONDS,
  invalidVideo as invalid,
  isVideoSeconds,
  pathSegments,
  timeOrderRefusal,
  type ParsedVideoLink,
  type SourceOf,
  type VideoProviderRules,
} from './videoLink'
import { youtubeRules } from './youtube'

export { MAX_VIDEO_SECONDS, isVideoSeconds, parseLinkSeconds, type ParsedVideoLink } from './videoLink'
export { isYouTubeVideoId } from './youtube'
export { isVimeoHash, isVimeoVideoId, vimeoPlayerUrl } from './vimeo'
export { driveVideoPreviewUrl, isDriveFileId, isDriveResourceKey } from './googleDrive'

/** Leverandørene Slaids kan vise video fra, i den rekkefølgen de nevnes for brukeren. */
const VIDEO_PROVIDER_RULES: { [P in VideoProvider]: VideoProviderRules<P> } = {
  youtube: youtubeRules,
  vimeo: vimeoRules,
  'google-drive': googleDriveRules,
}

export const VIDEO_PROVIDERS = Object.keys(VIDEO_PROVIDER_RULES) as VideoProvider[]

function rulesFor<P extends VideoProvider>(provider: P): VideoProviderRules<P> {
  return VIDEO_PROVIDER_RULES[provider]
}

/** Leverandørens regler, brukt på en referanse uten at kalleren må vite hvilken det er. */
function withRules<T>(
  source: VideoReference,
  apply: <P extends VideoProvider>(rules: VideoProviderRules<P>, source: SourceOf<P>) => T,
): T {
  return apply(rulesFor(source.provider), source as SourceOf<typeof source.provider>)
}

/** Om en verdi er navnet på en leverandør Slaids kjenner. */
export function isVideoProvider(value: unknown): value is VideoProvider {
  return typeof value === 'string' && Object.hasOwn(VIDEO_PROVIDER_RULES, value)
}

/** Den lengste etiketten en video kan ha, i tegn. */
export const VIDEO_LABEL_MAX_LENGTH = 120

/** Navnet på leverandøren slik brukeren ser det. */
export const VIDEO_PROVIDER_LABELS = Object.fromEntries(
  VIDEO_PROVIDERS.map((provider) => [provider, rulesFor(provider).label]),
) as Record<VideoProvider, string>

/** Leverandørene som en norsk oppramsing: «YouTube», «YouTube og Vimeo», «YouTube eller Vimeo». */
export function providerList(
  providers: readonly VideoProvider[] = VIDEO_PROVIDERS,
  conjunction: 'og' | 'eller' = 'og',
): string {
  const labels = [...new Set(providers)].map((provider) => VIDEO_PROVIDER_LABELS[provider])
  return labels.length <= 1 ? (labels[0] ?? '') : `${labels.slice(0, -1).join(', ')} ${conjunction} ${labels.at(-1)}`
}

/**
 * Om Slaids kan styre start, slutt, automatisk start og lyd av for
 * leverandøren. Når den ikke kan, har videoen alltid standardvalgene, og
 * dialogen og agenten tilbyr dem ikke.
 */
export function hasPlaybackOptions(provider: VideoProvider): boolean {
  return rulesFor(provider).player === 'api'
}

/**
 * Om videoen spilles i Slaids' isolerte avspillingsvert (YouTube, Vimeo), og
 * ikke som leverandørens egen spiller i en ramme (Google Drive).
 */
export function isHostVideoSource(source: VideoReference): source is HostVideoReference {
  return rulesFor(source.provider).player === 'api'
}

/** Leverandørene der start, slutt, automatisk start og lyd av kan velges. */
export const PLAYBACK_OPTION_PROVIDERS = VIDEO_PROVIDERS.filter(hasPlaybackOptions)

/** Teksten som vises når videoen ikke har noen etikett: «YouTube-video», «Vimeo-video». */
export function defaultVideoLabel(provider: VideoProvider): string {
  return `${VIDEO_PROVIDER_LABELS[provider]}-video`
}

export const DEFAULT_VIDEO_PLAYBACK: VideoPlayback = Object.freeze({
  startSeconds: 0,
  endSeconds: null,
  autoplay: false,
  muted: false,
})

/* ------------------------------------------------------------------ *
 * Tider skrevet av en person
 * ------------------------------------------------------------------ */

/**
 * Et tidspunkt slik en person skriver det i dialogen: `75`, `1:15` eller
 * `1:02:03`. Minutter og sekunder etter et kolon må være under 60.
 */
export function parseTimecode(value: string): number | null {
  const trimmed = value.trim()
  if (!/^\d{1,6}(?::\d{1,2}){0,2}$/.test(trimmed)) return null
  const parts = trimmed.split(':').map(Number)
  if (parts.slice(1).some((part) => part >= 60)) return null
  const total = parts.reduce((sum, part) => sum * 60 + part, 0)
  return isVideoSeconds(total) ? total : null
}

/** Sekunder som `m:ss` eller `t:mm:ss` – formen `parseTimecode` leser tilbake. */
export function formatTimecode(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const rest = String(whole % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

/* ------------------------------------------------------------------ *
 * Lenker
 * ------------------------------------------------------------------ */

const UNKNOWN_HOST_MESSAGE = `Slaids kan vise videoer fra ${providerList()}. Lim inn en lenke til youtube.com, youtu.be, vimeo.com eller drive.google.com.`

/**
 * Tolk en innlimt videolenke, og finn leverandøren ut fra vertsnavnet.
 *
 * Godtar https-lenker, også uten `https://` foran. Avviser alt annet med en
 * setning som sier hva som er galt: andre skjema, brukerinfo, porter, ukjente
 * eller etterlignede verter, innebyggingskode og det leverandørens egne
 * regler avviser.
 */
export function parseVideoLink(input: string): Result<ParsedVideoLink> {
  const text = input.trim()
  if (text === '') return invalid(`Lim inn en lenke til en video fra ${providerList(VIDEO_PROVIDERS, 'eller')}.`)
  if (/[<>"\s]/.test(text)) {
    return invalid(
      /</.test(text)
        ? 'Lim inn selve lenken til videoen, ikke innebyggingskoden.'
        : 'Lenken kan ikke inneholde mellomrom.',
    )
  }

  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return invalid('Dette er ikke en lenke Slaids kan lese.')
  }
  if (url.protocol !== 'https:') return invalid('Lenken må begynne med https://.')
  if (url.username !== '' || url.password !== '') {
    return invalid('Lenken kan ikke inneholde brukernavn eller passord.')
  }
  if (url.port !== '') return invalid('Lenken kan ikke ha et eget portnummer.')

  const provider = VIDEO_PROVIDERS.find((each) => rulesFor(each).ownsHost(url.hostname))
  if (!provider) return invalid(UNKNOWN_HOST_MESSAGE)
  const segments = pathSegments(url.pathname)
  if (segments === null) return invalid('Lenken har en ugyldig sti.')
  return rulesFor(provider).parse(url, segments)
}

/** Om en referanse er velformet: en kjent leverandør med gyldige felt. */
export function isValidVideoSource(source: unknown): source is VideoReference {
  if (typeof source !== 'object' || source === null) return false
  const { provider } = source as { provider?: unknown }
  if (!isVideoProvider(provider)) return false
  return withRules(source as VideoReference, (rules, each) => rules.isValid(each))
}

/** Videoens id hos leverandøren: video-id-en hos YouTube og Vimeo, fil-id-en i Google Drive. */
export function videoSourceId(source: VideoReference): string {
  return withRules(source, (rules, each) => rules.id(each))
}

/** En kopi av referansen med bare feltene den har. */
export function copyVideoSource<S extends VideoReference>(source: S): S {
  return withRules(source, (rules, each) => rules.copy(each)) as S
}

/** Om to referanser peker på den samme videoen, med den samme delingsnøkkelen. */
export function sameVideoSource(a: VideoReference, b: VideoReference): boolean {
  return videoSourceKey(a) === videoSourceKey(b)
}

/** En nøkkel som er lik for to referanser til den samme videoen, og bare da. */
export function videoSourceKey(source: VideoReference): string {
  return JSON.stringify(copyVideoSource(source))
}

/* ------------------------------------------------------------------ *
 * Lagret video
 * ------------------------------------------------------------------ */

/**
 * Hva som er galt med en lagret eller innsendt video, eller `null`.
 *
 * Det samme spørsmålet stilles av kommandoene, skjemaet ved lasting og import,
 * delte snapshots og agentoperasjonene. Det reparerer ingenting: en ugyldig
 * referanse avvises, den gjøres ikke om til noe som ser gyldig ut.
 */
export function videoMediaRefusal(media: VideoMedia): Refusal | null {
  if (!isValidVideoSource(media.source)) return invalid('Videoreferansen er ugyldig.')
  const { startSeconds, endSeconds, autoplay, muted } = media.playback
  if (!isVideoSeconds(startSeconds) || (endSeconds !== null && !isVideoSeconds(endSeconds))) {
    return invalid(`Tider må være hele sekunder mellom 0 og ${MAX_VIDEO_SECONDS}.`)
  }
  if (typeof autoplay !== 'boolean' || typeof muted !== 'boolean') {
    return invalid('Avspillingsvalgene er ugyldige.')
  }
  const order = timeOrderRefusal(startSeconds, endSeconds)
  if (order) return order
  const fixed = fixedPlaybackRefusal(media.source.provider, media.playback)
  if (fixed) return fixed
  if (media.label !== undefined) return videoLabelRefusal(media.label)
  return null
}

/** Avspillingsvalgene som er satt til noe annet enn standard. */
function changedPlaybackFields(playback: Partial<VideoPlayback>): (keyof VideoPlayback)[] {
  return (Object.keys(DEFAULT_VIDEO_PLAYBACK) as (keyof VideoPlayback)[]).filter(
    (field) => playback[field] !== undefined && playback[field] !== DEFAULT_VIDEO_PLAYBACK[field],
  )
}

/**
 * Avvisningen når en leverandør uten styrbar avspilling får andre valg enn
 * standard, eller `null`. Slaids lagrer aldri et valg den ikke kan håndheve.
 */
function fixedPlaybackRefusal(provider: VideoProvider, playback: Partial<VideoPlayback>): Refusal | null {
  if (hasPlaybackOptions(provider)) return null
  const fields = changedPlaybackFields(playback)
  if (fields.length === 0) return null
  return invalid(
    `${VIDEO_PROVIDER_LABELS[provider]} lar ikke Slaids styre start, slutt, automatisk start eller lyd. Videoen spilles fra begynnelsen med ${VIDEO_PROVIDER_LABELS[provider]}s egne kontroller.`,
    { fields },
  )
}

/** Om etiketten kan lagres: ren tekst på én linje, innenfor lengden. */
export function videoLabelRefusal(label: string): Refusal | null {
  if ([...label].length > VIDEO_LABEL_MAX_LENGTH) {
    return invalid(`Etiketten kan være høyst ${VIDEO_LABEL_MAX_LENGTH} tegn.`)
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(label)) return invalid('Etiketten må være én linje ren tekst.')
  return null
}

/**
 * En etikett slik den lagres: trimmet, og fraværende når den er tom.
 * Teksten tolkes aldri som HTML – den tegnes som tekst overalt.
 */
export function normalizedVideoLabel(label: string | undefined): string | undefined {
  const trimmed = label?.replace(/\s+/g, ' ').trim()
  return trimmed ? trimmed : undefined
}

/** En video bygget av deler, eller avvisningen som sier hvorfor den ikke kan lagres. */
export function videoMedia(
  source: VideoReference,
  playback: Partial<VideoPlayback> = {},
  label?: string,
): Result<VideoMedia> {
  const normalized = normalizedVideoLabel(label)
  const media: VideoMedia = {
    source: isVideoProvider(source.provider) ? copyVideoSource(source) : source,
    playback: { ...DEFAULT_VIDEO_PLAYBACK, ...playback },
    ...(normalized !== undefined ? { label: normalized } : {}),
  }
  return videoMediaRefusal(media) ?? ok(media)
}

/** Teksten en plassholder viser: etiketten, eller standardteksten. */
export function videoDisplayLabel(media: VideoMedia): string {
  return media.label ?? defaultVideoLabel(media.source.provider)
}

/** En dyp kopi, så to soner aldri deler samme objekt. */
export function cloneVideoMedia(media: VideoMedia): VideoMedia {
  return {
    source: copyVideoSource(media.source),
    playback: { ...media.playback },
    ...(media.label !== undefined ? { label: media.label } : {}),
  }
}

/** Om to videoer er den samme referansen med de samme valgene. */
export function sameVideoMedia(a: VideoMedia | null, b: VideoMedia | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    sameVideoSource(a.source, b.source) &&
    a.playback.startSeconds === b.playback.startSeconds &&
    a.playback.endSeconds === b.playback.endSeconds &&
    a.playback.autoplay === b.playback.autoplay &&
    a.playback.muted === b.playback.muted &&
    a.label === b.label
  )
}

/* ------------------------------------------------------------------ *
 * Adresser bygget fra en validert referanse
 * ------------------------------------------------------------------ */

/**
 * Den normaliserte lenken til videoen hos leverandøren, med starttiden. Brukes
 * til «Åpne i YouTube/Vimeo/Google Drive» og som kildetekst; alltid bygget fra referansen,
 * aldri fra det brukeren limte inn.
 */
export function videoWatchUrl(media: VideoMedia): string {
  return withRules(media.source, (rules, source) => rules.watchUrl(source, media.playback.startSeconds))
}

/** Om referansen har en egen tilgangsnøkkel som lagres og deles med presentasjonen. */
export function videoHasAccessKey(source: VideoReference): boolean {
  return withRules(source, (rules, each) => rules.hasAccessKey(each))
}

/** Om den lagrede lenken i seg selv gir tilgang til videoen (se `VideoProviderRules.linkGrantsAccess`). */
export function videoLinkGrantsAccess(source: VideoReference): boolean {
  return withRules(source, (rules, each) => rules.linkGrantsAccess(each))
}

/** Den normaliserte lenken til selve videoen, uten tider – det dialogen viser ved endring. */
export function videoSourceUrl(source: VideoReference): string {
  return withRules(source, (rules, each) => rules.sourceUrl(each))
}

/** «Åpne i YouTube», «Åpne i Vimeo». */
export function openAtProviderLabel(media: VideoMedia): string {
  return `Åpne i ${VIDEO_PROVIDER_LABELS[media.source.provider]}`
}

/* ------------------------------------------------------------------ *
 * Opprette og endre fra en innsendt beskrivelse
 * ------------------------------------------------------------------ */

/**
 * En video slik dialogen og agenten beskriver den. Hvert felt er valgfritt ved
 * endring: et utelatt felt beholder verdien videoen har.
 */
export interface VideoInput {
  /** En vanlig delbar lenke. Påkrevd når det ikke finnes noen video fra før. */
  link?: string
  /** `null` eller tom tekst fjerner etiketten. */
  label?: string | null
  startSeconds?: number
  /** `null` betyr til videoens naturlige slutt. */
  endSeconds?: number | null
  autoplay?: boolean
  muted?: boolean
}

/**
 * Videoen en beskrivelse gir, ut fra videoen som finnes fra før (eller `null`).
 *
 * Valideres i sin helhet før noe skrives: enten blir hele beskrivelsen en
 * gyldig video, eller så avvises den og ingenting endres.
 *
 * Rekkefølgen for tidene er eksplisitt valg, så tider fra lenken, så det som
 * var lagret – men lagrede tider følger bare med når lenken er den samme
 * videoen. Et nytt tidspunkt i lenken overskriver altså aldri et tidspunkt som
 * er oppgitt uttrykkelig i samme kall. Etikett og avspillingsvalg beholdes
 * også når videoen byttes.
 */
export function resolveVideoInput(current: VideoMedia | null, input: VideoInput): Result<VideoMedia> {
  const parsed = input.link !== undefined ? parseVideoLink(input.link) : null
  if (parsed && !parsed.ok) return parsed
  const link = parsed?.value ?? null
  const source = link?.source ?? current?.source
  if (!source) return invalid(`Lim inn en lenke til en video fra ${providerList(VIDEO_PROVIDERS, 'eller')}.`)

  const sameVideo = current !== null && sameVideoSource(current.source, source)
  const base = sameVideo ? current.playback : DEFAULT_VIDEO_PLAYBACK
  for (const [field, value] of [
    ['startSeconds', input.startSeconds],
    ['endSeconds', input.endSeconds ?? undefined],
  ] as const) {
    if (value !== undefined && !isVideoSeconds(value)) {
      return invalid(`Tider må være hele sekunder mellom 0 og ${MAX_VIDEO_SECONDS}.`, { field })
    }
  }
  const label = input.label === undefined ? current?.label : (input.label ?? undefined)
  if (label !== undefined) {
    const refusal = videoLabelRefusal(label.trim())
    if (refusal) return refusal
  }
  if (!hasPlaybackOptions(source.provider)) {
    // Bare det som sendes inn uttrykkelig, avvises; lagrede valg fra en
    // tidligere video byttes stille til standard, siden de ikke kan gjelde her.
    const refusal = fixedPlaybackRefusal(source.provider, {
      startSeconds: input.startSeconds,
      endSeconds: input.endSeconds,
      autoplay: input.autoplay,
      muted: input.muted,
    })
    return refusal ?? videoMedia(source, DEFAULT_VIDEO_PLAYBACK, label)
  }
  return videoMedia(
    source,
    {
      startSeconds: input.startSeconds ?? link?.times.startSeconds ?? base.startSeconds,
      endSeconds:
        input.endSeconds !== undefined
          ? input.endSeconds
          : (link?.times.endSeconds ?? base.endSeconds),
      autoplay: input.autoplay ?? current?.playback.autoplay ?? DEFAULT_VIDEO_PLAYBACK.autoplay,
      muted: input.muted ?? current?.playback.muted ?? DEFAULT_VIDEO_PLAYBACK.muted,
    },
    label,
  )
}
