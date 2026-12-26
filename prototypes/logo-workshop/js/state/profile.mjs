/* Farge og skrift: det som er valgt nå, og kombinasjonene som er lagret (K01, K02 …). */
import { completeIdentity } from '../identity/identity.mjs'
import { feedback, setFeedback } from './store.mjs'

export const COMBINATION = 'K'
export const combinationId = (number) => `${COMBINATION}${String(number).padStart(2, '0')}`
export const combinationNumber = (id) => Number(id.slice(COMBINATION.length))

export const currentIdentity = () => completeIdentity(feedback().identity ?? {})

/** `change` er 'draft' mens man drar i en glider eller velger farge, så feltet man holder i får stå. */
export const setIdentity = (patch, change = 'feedback') =>
  setFeedback({ ...feedback(), identity: completeIdentity({ ...currentIdentity(), ...patch }) }, change)

export const sameIdentity = (a, b) => JSON.stringify(completeIdentity(a)) === JSON.stringify(completeIdentity(b))

/** Lagrer det som er valgt under neste ledige nummer, eller finner det igjen hvis det alt er lagret. */
export function saveIdentity() {
  const all = feedback()
  const identity = currentIdentity()
  const existing = all.identities.find((other) => sameIdentity(other, identity))
  if (existing) return { id: existing.id, isNew: false }
  const number = (all.highest[COMBINATION] ?? 0) + 1
  const id = combinationId(number)
  setFeedback({ ...all, identities: [...all.identities, { id, ...identity }], highest: { ...all.highest, [COMBINATION]: number } })
  return { id, isNew: true }
}

export function removeIdentity(id) {
  const all = feedback()
  const { [id]: _verdict, ...verdicts } = all.verdicts
  setFeedback({ ...all, verdicts, identities: all.identities.filter((identity) => identity.id !== id) })
}
