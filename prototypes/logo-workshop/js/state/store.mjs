/*
 * Vurderinger, varianter og visningsvalg, lagret i denne nettleseren.
 *
 * `feedback` er brukerens arbeid og følger med i eksporten. `view` er bare hvordan
 * verkstedet er stilt inn her og nå, og blir igjen i nettleseren.
 *
 * @typedef {{ favorite?: boolean, rating?: number, comment?: string, rejected?: boolean }} Verdict
 * @typedef {{ id: string, concept: string, values: Record<string, number> }} Variant
 * @typedef {import('../identity/identity.mjs').Identity} Identity
 * @typedef {{ verdicts: Record<string, Verdict>, variants: Variant[], drafts: Record<string, Record<string, number>>, highest: Record<string, number>, identity: Identity | null, identities: (Identity & { id: string })[] }} Feedback
 */
const KEYS = { feedback: 'slaids-logoverksted/tilbakemeldinger', view: 'slaids-logoverksted/visning' }

/** @returns {Feedback} */
export const emptyFeedback = () => ({ verdicts: {}, variants: [], drafts: {}, highest: {}, identity: null, identities: [] })

const defaultView = {
  family: 'alle',
  onlyFavorites: false,
  showRejected: false,
  size: 260,
  dark: false,
  bare: false,
  compare: [],
  rows: { large: true, small: true, name: true },
  ground: 'both',
  surroundings: 'A01',
}

const read = (key, fallback) => {
  try {
    const stored = JSON.parse(localStorage.getItem(key))
    return stored && typeof stored === 'object' ? { ...fallback, ...stored } : fallback
  } catch {
    return fallback
  }
}

const state = { feedback: read(KEYS.feedback, emptyFeedback()), view: read(KEYS.view, defaultView) }
const listeners = new Set()
let storageWorks = true

const notify = (change) => listeners.forEach((listener) => listener(change))

function save(part) {
  try {
    localStorage.setItem(KEYS[part], JSON.stringify(state[part]))
    storageWorks = true
  } catch {
    storageWorks = false
  }
}

export const feedback = () => state.feedback
export const view = () => state.view
/** Usant når nettleseren ikke lar oss lagre, for eksempel i privat modus. */
export const canStore = () => storageWorks

/** `listener` får vite hva som er endret: 'feedback', 'comment', 'draft' eller 'view'. */
export const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setFeedback(next, change = 'feedback') {
  state.feedback = next
  save('feedback')
  notify(change)
}

export function setView(patch) {
  state.view = { ...state.view, ...patch }
  save('view')
  notify('view')
}

/** Tegner siden på nytt når noe som ikke lagres, er stilt om. */
export const redrawView = () => notify('view')

export const verdictOf = (id) => state.feedback.verdicts[id] ?? {}

/** Endrer én vurdering. Tomme felt fjernes, så eksporten bare inneholder det som er sagt. */
export function setVerdict(id, patch) {
  const merged = Object.fromEntries(Object.entries({ ...verdictOf(id), ...patch }).filter(([, value]) => value))
  const { [id]: _previous, ...others } = state.feedback.verdicts
  const verdicts = Object.keys(merged).length ? { ...others, [id]: merged } : others
  setFeedback({ ...state.feedback, verdicts }, 'comment' in patch ? 'comment' : 'feedback')
}

/** En påbegynt justering som ikke er lagret som variant. Uten avvik fjernes den. */
export function setDraft(id, values) {
  const { [id]: _previous, ...others } = state.feedback.drafts
  const drafts = values && Object.keys(values).length ? { ...others, [id]: values } : others
  setFeedback({ ...state.feedback, drafts }, 'draft')
}

/**
 * Lagrer en variant under neste ledige nummer. Et nummer brukes aldri på nytt,
 * heller ikke når varianten er slettet, så en kommentar aldri kan peke feil.
 */
export function addVariant(concept, values) {
  const number = (state.feedback.highest[concept] ?? 0) + 1
  const variant = { id: `${concept}-v${number}`, concept, values }
  setFeedback({
    ...state.feedback,
    variants: [...state.feedback.variants, variant],
    highest: { ...state.feedback.highest, [concept]: number },
  })
  return variant
}

export function removeVariant(id) {
  const { [id]: _verdict, ...verdicts } = state.feedback.verdicts
  const { [id]: _draft, ...drafts } = state.feedback.drafts
  setFeedback({ ...state.feedback, verdicts, drafts, variants: state.feedback.variants.filter((v) => v.id !== id) })
}

// En annen fane har lagret: ta inn det den skrev, så ingen av dem overskriver den andre.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', ({ key }) => {
    const part = Object.keys(KEYS).find((name) => KEYS[name] === key)
    if (part !== 'feedback') return
    state.feedback = read(KEYS.feedback, emptyFeedback())
    notify('feedback')
  })
}
