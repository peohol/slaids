/* Knappene for favoritt, stjerner, forkasting og sammenligning, felles for alle visninger. */
import { setVerdict, setView, verdictOf, view } from '../state/store.mjs'
import { button, h, icon, toast } from './dom.mjs'

export const MAX_COMPARE = 6

export const toggleFavorite = (id) => setVerdict(id, { favorite: !verdictOf(id).favorite })
export const rate = (id, rating) => setVerdict(id, { rating: verdictOf(id).rating === rating ? 0 : rating })

export function toggleRejected(id) {
  const rejected = !verdictOf(id).rejected
  setVerdict(id, { rejected })
  if (rejected) toast(`${id} er forkastet`, { text: 'Angre', run: () => setVerdict(id, { rejected: false }) })
}

export function toggleCompare(id) {
  const { compare } = view()
  if (compare.includes(id)) setView({ compare: compare.filter((other) => other !== id) })
  else if (compare.length < MAX_COMPARE) setView({ compare: [...compare, id] })
  else toast(`Du kan sammenligne ${MAX_COMPARE} om gangen. Fjern ett først.`)
}

export const favoriteButton = (id) =>
  button({
    icon: 'heart', label: `Favoritt ${id}`, class: 'button--favorite', 'data-key': `favoritt:${id}`,
    'aria-pressed': String(Boolean(verdictOf(id).favorite)), onclick: () => toggleFavorite(id),
  })

export const rejectButton = (id, text) =>
  button({
    icon: 'reject', text, label: text ? null : `Forkast ${id}`, 'data-key': `forkast:${id}`,
    'aria-pressed': String(Boolean(verdictOf(id).rejected)), onclick: () => toggleRejected(id),
  })

export const compareButton = (id, text) =>
  button({
    icon: 'compare', text, label: text ? null : `Sammenlign ${id}`, 'data-key': `sammenlign:${id}`,
    'aria-pressed': String(view().compare.includes(id)), onclick: () => toggleCompare(id),
  })

export const starButtons = (id) => {
  const { rating = 0 } = verdictOf(id)
  return h('div', { class: 'stars', role: 'group', 'aria-label': `Vurdering av ${id}` },
    [1, 2, 3, 4, 5].map((value) =>
      h('button', {
        type: 'button', class: value <= rating ? 'star star--on' : 'star', 'data-key': `stjerne:${id}:${value}`,
        'aria-pressed': String(value === rating), 'aria-label': `${value} av 5 stjerner`, onclick: () => rate(id, value),
      }, icon('star'))))
}
