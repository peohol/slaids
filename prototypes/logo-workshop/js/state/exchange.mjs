/*
 * Tilbakemeldinger inn og ut: JSON-fil for å flytte dem mellom adresser, og en
 * Markdown-tekst som kan limes rett inn i en samtale med Claude.
 */
import { completeValues, conceptById, concepts, families, originalValues } from '../concepts/index.mjs'
import { completeIdentity, describeIdentity, SYMBOL_ID } from '../identity/identity.mjs'
import { palettes } from '../identity/palettes.mjs'
import { typefaces } from '../identity/typefaces.mjs'
import { COMBINATION, combinationId, combinationNumber, sameIdentity } from './profile.mjs'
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
  for (const identity of Array.isArray(raw.identities) ? raw.identities : []) {
    if (!isRecord(identity) || !new RegExp(`^${COMBINATION}\\d{2,}$`).test(identity.id)) unknown += 1
    else feedback.identities.push({ id: identity.id, ...completeIdentity(identity) })
  }
  if (isRecord(raw.identity)) feedback.identity = completeIdentity(raw.identity)
  const known = new Set([concepts, palettes, typefaces, feedback.variants, feedback.identities].flat().map(({ id }) => id))
  for (const [id, value] of Object.entries(isRecord(raw.verdicts) ? raw.verdicts : {})) {
    const verdict = cleanVerdict(value)
    if (!known.has(id)) unknown += 1
    else if (verdict) feedback.verdicts[id] = verdict
  }
  for (const [id, values] of Object.entries(isRecord(raw.drafts) ? raw.drafts : {})) {
    if (!known.has(id) || !conceptById(conceptOf(id)) || !isRecord(values)) continue
    // Bare feltene filen nevner; resten hører til utgangspunktet, som kan være en variant.
    const complete = completeValues(conceptById(conceptOf(id)), values)
    const draft = Object.fromEntries(Object.entries(complete).filter(([key]) => key in values))
    if (Object.keys(draft).length) feedback.drafts[id] = draft
  }
  for (const { id, concept } of feedback.variants) {
    feedback.highest[concept] = Math.max(feedback.highest[concept] ?? 0, Number(id.split('-v')[1]))
  }
  for (const { id } of feedback.identities) {
    feedback.highest[COMBINATION] = Math.max(feedback.highest[COMBINATION] ?? 0, combinationNumber(id))
  }
  for (const [id, number] of Object.entries(isRecord(raw.highest) ? raw.highest : {})) {
    if ((conceptById(id) || id === COMBINATION) && Number.isInteger(number)) feedback.highest[id] = Math.max(feedback.highest[id] ?? 0, number)
  }
  return { feedback, unknown }
}

const sameVariant = (a, b) =>
  JSON.stringify(completeValues(conceptById(a.concept), a.values)) === JSON.stringify(completeValues(conceptById(b.concept), b.values))

/**
 * Legger importerte tilbakemeldinger oppå dem som finnes. Filen vinner for
 * forslag begge har ment noe om. To ulike varianter eller kombinasjoner med
 * samme ID beholdes begge: den importerte får neste ledige nummer.
 */
export function merge(current, incoming) {
  const highest = { ...current.highest }
  for (const [id, number] of Object.entries(incoming.highest)) highest[id] = Math.max(highest[id] ?? 0, number)
  const renamed = {}
  const combine = (mine, theirs, same, seriesOf, idOf) => {
    const all = [...mine]
    for (const item of theirs) {
      const existing = all.find(({ id }) => id === item.id)
      if (existing && same(existing, item)) continue
      if (existing) renamed[item.id] = idOf(seriesOf(item), (highest[seriesOf(item)] += 1))
      all.push({ ...item, id: renamed[item.id] ?? item.id })
    }
    return all
  }
  const variants = combine(current.variants, incoming.variants, sameVariant, ({ concept }) => concept, (concept, number) => `${concept}-v${number}`)
  const identities = combine(current.identities, incoming.identities, sameIdentity, () => COMBINATION, (_, number) => combinationId(number))
  const rename = (record) => Object.fromEntries(Object.entries(record).map(([id, value]) => [renamed[id] ?? id, value]))
  return {
    verdicts: { ...current.verdicts, ...rename(incoming.verdicts) },
    drafts: { ...current.drafts, ...rename(incoming.drafts) },
    variants,
    highest,
    identity: incoming.identity ?? current.identity,
    identities,
  }
}

const number = (value) => String(value).replace('.', ',')

/** «Hjørneradius 84 → 40» for alt som avviker fra utgangspunktet. */
export const describeChanges = (concept, values, from = originalValues(concept)) =>
  concept.controls
    .filter(({ key }) => key in values && values[key] !== from[key])
    .map(({ key, label, unit }) => `${label} ${number(from[key])}${unit} → ${number(values[key])}${unit}`)

const stars = (rating) => (rating ? `${'★'.repeat(rating)}${'☆'.repeat(5 - rating)} (${rating} av 5)` : '')

/** Overskrift med favoritt og stjerner, og kommentaren som sitat rett under `details`. */
function judged(id, name, verdict, details = []) {
  const marks = [verdict.favorite && 'favoritt', stars(verdict.rating), verdict.rejected && 'forkastet'].filter(Boolean)
  return [
    `### ${[`${id} ${name}`.trim(), ...marks].join(' · ')}`,
    ...details.flatMap((detail) => ['', detail]),
    ...(verdict.comment ? ['', ...verdict.comment.trim().split('\n').map((line) => `> ${line}`)] : []),
  ]
}

function section(id, feedback) {
  const concept = conceptById(conceptOf(id))
  const variant = feedback.variants.find((v) => v.id === id)
  const base = variant ? completeValues(concept, variant.values) : originalValues(concept)
  const draft = feedback.drafts[id]
  const lines = judged(id, concept.name, feedback.verdicts[id] ?? {},
    variant ? [`Variant av ${concept.id}: ${describeChanges(concept, base).join('; ') || 'lik originalen'}`] : [])
  if (draft) lines.push('', `Påbegynt justering, ikke lagret: ${describeChanges(concept, { ...base, ...draft }, base).join('; ')}`)
  return lines.join('\n')
}

/** Farge og skrift: det som er valgt nå, lagrede kombinasjoner, og det som er ment om paletter og skrifter. */
function identitySection({ verdicts, identity, identities }) {
  const list = [
    ...identities.map((saved) => judged(saved.id, '', verdicts[saved.id] ?? {}, [`${describeIdentity(saved).join('; ')}.`])),
    ...[...palettes, ...typefaces].filter(({ id }) => verdicts[id]).map(({ id, name }) => judged(id, name, verdicts[id])),
  ]
  if (!identity && !list.length) return []
  return [
    '',
    `## Farge og skrift til ${SYMBOL_ID}`,
    ...(identity ? ['', `Valgt nå: ${describeIdentity(identity).join('; ')}.`] : []),
    ...list.flatMap((lines) => ['', ...lines]),
  ]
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
  const profile = identitySection(feedback)
  const untouched = ids.filter((id) => !touched.includes(id))
  const values = Object.fromEntries([
    ...feedback.variants.map(({ id, values: v }) => [id, v]),
    ...Object.entries(feedback.drafts).map(([id, v]) => [`${id} (ikke lagret)`, v]),
    ...feedback.identities.map(({ id, ...values }) => [id, values]),
    ...(feedback.identity ? [['Farge og skrift, valgt nå', feedback.identity]] : []),
  ])

  return [
    '# Tilbakemeldinger på logoforslagene til Slaids',
    '',
    `Fra logoverkstedet (\`prototypes/logo-workshop\`), ${new Date().toLocaleDateString('nb-NO', { day: 'numeric', month: 'long', year: 'numeric' })}. ID-ene er permanente. Første bokstav er konseptfamilien: ${families.map(({ id, name }) => `${id} ${name}`).join(', ')}. P er fargepaletter, T er skrifter, og K er lagrede kombinasjoner av dem.`,
    ...profile,
    ...groups.flatMap(([title, list]) => ['', `## ${title}`, ...list.flatMap((id) => ['', section(id, feedback)])]),
    ...(groups.length || profile.length ? [] : ['', 'Ingen forslag er vurdert ennå.']),
    ...(untouched.length && groups.length ? ['', '## Uten vurdering', '', untouched.join(', ')] : []),
    ...(Object.keys(values).length
      ? ['', '## Parameterverdier', '', '```json', JSON.stringify(values, null, 2), '```']
      : []),
    '',
  ].join('\n')
}
