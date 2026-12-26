import { inline, symbol, withName } from '../render.mjs'
import { allEntries, entryById } from '../state/entries.mjs'
import { setView, view } from '../state/store.mjs'
import { button, choice, drawing, h, redraw } from './dom.mjs'
import { favoriteButton, MAX_COMPARE, starButtons } from './verdict.mjs'

const SMALL = [16, 24, 32, 48]
const ROWS = [['large', 'Store'], ['small', 'Små'], ['name', 'Med navn']]

const picker = (current, onPick) =>
  h('select', { class: 'field', 'aria-label': current ? `Bytt ut ${current}` : 'Legg til forslag', 'data-key': `bytt:${current ?? 'ny'}`, onchange: ({ target }) => target.value && onPick(target.value) },
    !current && h('option', { value: '' }, 'Velg forslag …'),
    allEntries()
      .filter(({ id }) => id === current || !view().compare.includes(id))
      .map(({ id, name }) => h('option', { value: id, selected: id === current }, `${id} ${name}`)))

function column(entry, index) {
  const { id, name, concept, base } = entry
  const { compare, rows, ground } = view()
  const mark = inline(symbol(concept, base))
  const grounds = ground === 'both' ? ['light', 'dark'] : [ground]
  return h('li', { class: 'column', 'aria-label': `${id} ${name}` },
    h('div', { class: 'column__head' },
      picker(id, (value) => setView({ compare: compare.map((other, i) => (i === index ? value : other)) })),
      button({ icon: 'close', label: `Fjern ${id}`, 'data-key': `fjern:${id}`, onclick: () => setView({ compare: compare.filter((other) => other !== id) }) })),
    grounds.map((g) => h('div', { class: `column__ground ground--${g}` },
      rows.large && drawing(mark, 'drawing column__large'),
      rows.small && h('div', { class: 'column__small' }, SMALL.map((size) => drawing(mark, 'pixels__drawing', { style: `width:${size}px;height:${size}px` }))),
      rows.name && drawing(inline(withName(concept, base)), 'drawing column__name'))),
    h('div', { class: 'row row--between' }, starButtons(id), favoriteButton(id)),
    h('a', { class: 'link', href: `#/forslag/${id}` }, 'Åpne og juster'))
}

export function renderCompare(container) {
  const { compare, rows, ground } = view()
  const chosen = compare.map(entryById).filter(Boolean)
  redraw(container,
    h('div', { class: 'toolbar' },
      h('div', { class: 'toolbar__filters' },
        ROWS.map(([key, text]) => button({ text, 'data-key': `rad:${key}`, 'aria-pressed': String(rows[key]), onclick: () => setView({ rows: { ...rows, [key]: !rows[key] } }) })),
        choice('Bakgrunn', [['light', 'Lys'], ['dark', 'Mørk'], ['both', 'Begge']], ground, (value) => setView({ ground: value })),
        chosen.length > 0 && button({ text: 'Tøm', onclick: () => setView({ compare: [] }) }))),
    h('ul', { class: 'columns', style: `--columns:${Math.max(3, Math.min(MAX_COMPARE, chosen.length + (chosen.length < MAX_COMPARE ? 1 : 0)))}` },
      chosen.map(column),
      chosen.length < MAX_COMPARE && h('li', { class: 'column column--empty' },
        h('p', {}, chosen.length ? 'Legg til ett til' : 'Velg opptil seks forslag her, eller med sammenlign-knappen i galleriet.'),
        picker(null, (value) => setView({ compare: [...compare, value] })))))
}
