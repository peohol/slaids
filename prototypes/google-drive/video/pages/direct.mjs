// PROTOTYPE – ikke produksjonskode (IMPLEMENTATION_PLAN.md § 26.1, etappe 2).
// Fyller video-elementet i direct.html og logger hva som skjer.

const DRIVE_FILE_ID = /^[A-Za-z0-9_-]{20,100}$/
const q = new URLSearchParams(location.search)
const id = q.get('id') ?? ''
const SOURCES = {
  'usercontent-view': (fileId) => `https://drive.usercontent.google.com/download?id=${fileId}&export=view`,
  'uc-view': (fileId) => `https://drive.google.com/uc?export=view&id=${fileId}`,
  'uc-download': (fileId) => `https://drive.google.com/uc?export=download&id=${fileId}`,
  // Dokumentert, men uten nøkkel: forventet avvist.
  'api-nokey': (fileId) => `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
}

const video = document.getElementById('v')
const out = document.getElementById('out')
const events = []
window.probe = { events, video }
const log = (type, detail = null) => {
  events.push({ type, detail, at: Math.round(performance.now()) })
  out.textContent = events.map((e) => `${e.at} ${e.type} ${e.detail ?? ''}`).join('\n')
}

for (const type of ['loadstart', 'loadedmetadata', 'canplay', 'playing', 'pause', 'seeking', 'seeked', 'ended', 'stalled']) {
  video.addEventListener(type, () => log(type, type === 'loadedmetadata' ? `${video.duration}s ${video.videoWidth}x${video.videoHeight}` : null))
}
video.addEventListener('error', () => log('error', video.error ? `${video.error.code} ${video.error.message}` : 'ukjent'))

const build = SOURCES[q.get('src')]
if (!DRIVE_FILE_ID.test(id) || !build) {
  log('error', 'ugyldig id eller kilde')
} else {
  if (q.get('co') === 'anonymous') video.crossOrigin = 'anonymous'
  video.src = build(id)
  log('src', video.src)
}
