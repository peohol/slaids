import { families } from '../concepts/index.mjs'
import { inline, primary, symbol } from '../render.mjs'
import { allEntries, entryById, visibleEntries } from '../state/entries.mjs'
import { setView, verdictOf, view } from '../state/store.mjs'
import { button, choice, drawing, h, redraw } from './dom.mjs'
import { compareButton, favoriteButton, starButtons } from './verdict.mjs'

const card = (entry) => {
  const { id, name, concept, base, isVariant } = entry
  const verdict = verdictOf(id)
  return h('li', { class: 'card', 'data-rejected': verdict.rejected ?? false, 'data-id': id },
    h('a', { class: 'plate', href: `#/forslag/${id}`, 'aria-label': `Åpne ${id} ${name}`, 'data-key': `åpne:${id}` },
      drawing(inline(primary(concept, base)), concept.wordmark ? 'drawing drawing--word' : 'drawing'),
      concept.wordmark && drawing(inline(symbol(concept, base)), 'drawing drawing--companion')),
    h('div', { class: 'card__label' },
      h('div', { class: 'card__title' },
        h('span', { class: 'id' }, id),
        h('span', { class: 'card__name' }, name),
        isVariant && h('span', { class: 'tag' }, 'Variant'),
        verdict.rejected && h('span', { class: 'tag' }, 'Forkastet')),
      h('p', { class: 'card__idea' }, concept.idea),
      h('div', { class: 'card__actions' }, starButtons(id), h('div', { class: 'row' }, compareButton(id), favoriteButton(id)))))
}

const toolbar = () => {
  const { family, onlyFavorites, showRejected, size, bare } = view()
  const rejected = allEntries().filter(({ id }) => verdictOf(id).rejected).length
  const toggle = (key, text, on) =>
    button({ text, 'data-key': key, 'aria-pressed': String(on), onclick: () => setView({ [key]: !on }) })
  return h('div', { class: 'toolbar' },
    h('div', { class: 'toolbar__families' },
      choice('Konseptfamilie', [['alle', 'Alle'], ...families.map(({ id, name }) => [id, `${id} ${name}`])], family, (value) => setView({ family: value }))),
    h('div', { class: 'toolbar__filters' },
      toggle('onlyFavorites', 'Bare favoritter', onlyFavorites),
      (rejected > 0 || showRejected) && toggle('showRejected', `Vis forkastede (${rejected})`, showRejected),
      toggle('bare', 'Skjul tekst', bare),
      h('label', { class: 'size' }, 'Størrelse',
        h('input', {
          type: 'range', min: 130, max: 460, step: 10, value: size, 'data-key': 'størrelse',
          // Rutenettet følger med mens man drar; valget lagres når man slipper.
          oninput: ({ target }) => document.documentElement.style.setProperty('--card', `${target.value}px`),
          onchange: ({ target }) => setView({ size: Number(target.value) }),
        }))))
}

/** Det som er valgt til sammenligning, alltid ett trykk unna. */
const tray = () => {
  const chosen = view().compare.map(entryById).filter(Boolean)
  return chosen.length > 0 && h('div', { class: 'tray' },
    h('ul', { class: 'tray__list' },
      chosen.map(({ id, concept, base }) =>
        h('li', {}, h('button', {
          type: 'button', class: 'tray__item', 'data-key': `skuff:${id}`, 'aria-label': `Fjern ${id} fra sammenligningen`, title: `Fjern ${id}`,
          onclick: () => setView({ compare: view().compare.filter((other) => other !== id) }),
        }, drawing(inline(symbol(concept, base))), h('span', { class: 'id' }, id))))),
    h('a', { class: 'button button--primary', href: '#/sammenlign' }, chosen.length > 1 ? `Sammenlign ${chosen.length}` : 'Til sammenligning'))
}

export function renderGallery(container) {
  const entries = visibleEntries()
  document.documentElement.style.setProperty('--card', `${view().size}px`)
  redraw(container,
    toolbar(),
    entries.length
      ? h('ul', { class: 'grid', 'data-bare': view().bare }, entries.map(card))
      : h('p', { class: 'empty' }, view().onlyFavorites
        ? 'Ingen favoritter her ennå. Trykk på hjertet på et forslag for å samle det her.'
        : 'Ingen forslag passer med filtrene.'),
    tray())
  showChosenFamily(container.querySelector('.toolbar__families'))
}

/** På smale skjermer ruller familiene sidelengs. Den valgte skal alltid være synlig. */
function showChosenFamily(rail) {
  const chosen = rail.querySelector('[aria-pressed="true"]').getBoundingClientRect()
  const frame = rail.getBoundingClientRect()
  rail.scrollLeft += chosen.left + chosen.width / 2 - (frame.left + frame.width / 2)
}
