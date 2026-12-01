// PROTOTYPE – ikke produksjonskode (IMPLEMENTATION_PLAN.md § 26.1, etappe 2).
// Avspillingsvertens del for Drive: én ramme til Drives forhåndsvisning, bygget
// fra en validert id. Ingen Google-kode i verten, ingen meldinger til Drive.

const DRIVE_FILE_ID = /^[A-Za-z0-9_-]{20,100}$/
const DRIVE_RESOURCE_KEY = /^[A-Za-z0-9_-]{1,100}$/

const params = new URLSearchParams(location.hash.slice(1))
const id = params.get('id') ?? ''
const rk = params.get('rk')

if (DRIVE_FILE_ID.test(id) && (rk === null || DRIVE_RESOURCE_KEY.test(rk))) {
  const url = new URL(`https://drive.google.com/file/d/${id}/preview`)
  if (rk !== null) url.searchParams.set('resourcekey', rk)
  const frame = document.createElement('iframe')
  frame.title = 'Google Drive-video'
  frame.allow = 'autoplay; encrypted-media; fullscreen'
  frame.allowFullscreen = true
  // Vertens egen regel (strict-origin) gjelder; Drive ser bare vertens origin.
  frame.src = url.toString()
  document.body.append(frame)
} else {
  document.body.textContent = 'Ugyldig referanse.'
}
