/*
 * Tilbakemeldinger inn og ut: JSON-fil for å flytte dem mellom adresser, og en
 * Markdown-tekst som kan limes rett inn i en samtale med Claude.
 */
import { completeValues, conceptById, concepts, families, originalValues } from '../concepts/index.mjs'
import { emptyFeedback } from './store.mjs'

const FORMAT = 'slaids-logoverksted'
const VERSION = 1

export const toJson = (feedback) =>
  `${JSON.stringify({ format: FORMAT, version: VERSION, exported: new Date().toISOString(), ...feedback }, null, 2)}\n`

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const conceptOf = (id) => id.split('-v')[0]

function cleanVerdict(raw) {
  if (!isRecord(raw)) return null
  const rating = Math.round(Number(raw.rating))
  const verdict = {
    ...(raw.favorite === true && { favorite: true }),
    ...(rating >= 1 && rating <= 5 && { rating }),
    ...(typeof raw.comment === 'string' && raw.comment.trim() && { comment: raw.comment }),
    ...(raw.rejected === true && { rejected: true }),
  }
  return Object.keys(verdict).length ? verdict : null
}

/**
 * Leser en eksportert fil. Kaster med en forklaring når filen ikke er fra
 * verkstedet. Vurderinger av forslag som ikke lenger finnes, telles og utelates.
 */
export function fromJson(text) {
  let raw
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('Filen er ikke en gyldig JSON-fil.')
  }
  if (!isRecord(raw) || raw.format !== FORMAT) throw new Error('Filen er ikke eksportert fra logoverkstedet.')
  if (raw.version > VERSION) throw new Error('Filen kommer fra en nyere versjon av verkstedet.')

  const feedback = emptyFeedback()
  let unknown = 0
  for (const variant of Array.isArray(raw.variants) ? raw.variants : []) {
    const concept = isRecord(variant) && conceptById(variant.concept)
    if (!concept || !/^[A-Z]\d+-v\d+$/.test(variant.id) || conceptOf(variant.id) !== concept.id) unknown += 1
    else feedback.variants.push({ id: variant.id, concept: concept.id, values: completeValues(concept, variant.values) })
  }
  const known = new Set([...concepts.map(({ id }) => id), ...feedback.variants.map(({ id }) => id)])
  for (const [id, value] of Object.entries(isRecord(raw.verdicts) ? raw.verdicts : {})) {
    const verdict = cleanVerdict(value)
    if (!known.has(id)) unknown += 1
    else if (verdict) feedback.verdicts[id] = verdict
  }
  for (const [id, values] of Object.entries(isRecord(raw.drafts) ? raw.drafts : {})) {
    if (!known.has(id) || !isRecord(values)) continue
    // Bare feltene filen nevner; resten hører til utgangspunktet, som kan være en variant.
    const complete = completeValues(conceptById(conceptOf(id)), values)
    const draft = Object.fromEntries(Object.entries(complete).filter(([key]) => key in values))
    if (Object.keys(draft).length) feedback.drafts[id] = draft
  }
  for (const { id, concept } of feedback.variants) {
    feedback.highest[concept] = Math.max(feedback.highest[concept] ?? 0, Number(id.split('-v')[1]))
  }
  for (const [id, number] of Object.entries(isRecord(raw.highest) ? raw.highest : {})) {
    if (conceptById(id) && Number.isInteger(number)) feedback.highest[id] = Math.max(feedback.highest[id] ?? 0, number)
  }
  return { feedback, unknown }
}

/**
 * Legger importerte tilbakemeldinger oppå dem som finnes. Filen vinner for
 * forslag begge har ment noe om. To ulike varianter med samme ID beholdes
 * begge: den importerte får neste ledige nummer.
 */
export function merge(current, incoming) {
  const same = (a, b) => JSON.stringify(completeValues(conceptById(a.concept), a.values)) === JSON.stringify(completeValues(conceptById(b.concept), b.values))
  const variants = [...current.variants]
  const highest = { ...current.highest }
  for (const [id, number] of Object.entries(incoming.highest)) highest[id] = Math.max(highest[id] ?? 0, number)
  const renamed = {}
  for (const variant of incoming.variants) {
    const existing = variants.find(({ id }) => id === variant.id)
    if (existing && same(existing, variant)) continue
    if (existing) {
      highest[variant.concept] += 1
      renamed[variant.id] = `${variant.concept}-v${highest[variant.concept]}`
    }
    variants.push({ ...variant, id: renamed[variant.id] ?? variant.id })
  }
  const rename = (record) => Object.fromEntries(Object.entries(record).map(([id, value]) => [renamed[id] ?? id, value]))
  return {
    verdicts: { ...current.verdicts, ...rename(incoming.verdicts) },
    drafts: { ...current.drafts, ...rename(incoming.drafts) },
    variants,
    highest,
  }
}

const number = (value) => String(value).replace('.', ',')

/** «Hjørneradius 84 → 40» for alt som avviker fra utgangspunktet. */
export const describeChanges = (concept, values, from = originalValues(concept)) =>
  concept.controls
    .filter(({ key }) => key in values && values[key] !== from[key])
    .map(({ key, label, unit }) => `${label} ${number(from[key])}${unit} → ${number(values[key])}${unit}`)

const stars = (rating) => (rating ? `${'★'.repeat(rating)}${'☆'.repeat(5 - rating)} (${rating} av 5)` : '')

function section(id, feedback) {
  const concept = conceptById(conceptOf(id))
  const verdict = feedback.verdicts[id] ?? {}
  const variant = feedback.variants.find((v) => v.id === id)
  const base = variant ? completeValues(concept, variant.values) : originalValues(concept)
  const draft = feedback.drafts[id]
  const marks = [verdict.favorite && 'favoritt', stars(verdict.rating), verdict.rejected && 'forkastet'].filter(Boolean)
  const lines = [`### ${id} ${concept.name}${marks.length ? ` · ${marks.join(' · ')}` : ''}`]
  if (variant) lines.push('', `Variant av ${concept.id}: ${describeChanges(concept, base).join('; ') || 'lik originalen'}`)
  if (verdict.comment) lines.push('', ...verdict.comment.trim().split('\n').map((line) => `> ${line}`))
  if (draft) lines.push('', `Påbegynt justering, ikke lagret: ${describeChanges(concept, { ...base, ...draft }, base).join('; ')}`)
  return lines.join('\n')
}

/** Alt som er ment noe om, sortert i det som er likt, vurdert og forkastet. */
export function toMarkdown(feedback) {
  const ids = concepts.flatMap(({ id }) => [id, ...feedback.variants.filter((v) => v.concept === id).map((v) => v.id)])
  const touched = ids.filter((id) => id.includes('-v') || feedback.verdicts[id] || feedback.drafts[id])
  const verdict = (id) => feedback.verdicts[id] ?? {}
  const groups = [
    ['Favoritter', touched.filter((id) => verdict(id).favorite && !verdict(id).rejected)],
    ['Andre vurderte forslag', touched.filter((id) => !verdict(id).favorite && !verdict(id).rejected)],
    ['Forkastet', touched.filter((id) => verdict(id).rejected)],
  ].filter(([, list]) => list.length)
  const untouched = ids.filter((id) => !touched.includes(id))
  const values = Object.fromEntries([
    ...feedback.variants.map(({ id, values: v }) => [id, v]),
    ...Object.entries(feedback.drafts).map(([id, v]) => [`${id} (ikke lagret)`, v]),
  ])

  return [
    '# Tilbakemeldinger på logoforslagene til Slaids',
    '',
    `Fra logoverkstedet (\`prototypes/logo-workshop\`), ${new Date().toLocaleDateString('nb-NO', { day: 'numeric', month: 'long', year: 'numeric' })}. ID-ene er permanente. Første bokstav er konseptfamilien: ${families.map(({ id, name }) => `${id} ${name}`).join(', ')}.`,
    ...groups.flatMap(([title, list]) => ['', `## ${title}`, ...list.flatMap((id) => ['', section(id, feedback)])]),
    ...(groups.length ? [] : ['', 'Ingen forslag er vurdert ennå.']),
    ...(untouched.length && groups.length ? ['', '## Uten vurdering', '', untouched.join(', ')] : []),
    ...(Object.keys(values).length
      ? ['', '## Parameterverdier', '', '```json', JSON.stringify(values, null, 2), '```']
      : []),
    '',
  ].join('\n')
}
