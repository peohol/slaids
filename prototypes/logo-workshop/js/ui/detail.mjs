import { families, originalValues } from '../concepts/index.mjs'
import { inline, primary, symbol, withName } from '../render.mjs'
import { allEntries, changes, currentValues, entryById, visibleEntries } from '../state/entries.mjs'
import { describeChanges } from '../state/exchange.mjs'
import { addVariant, feedback, removeVariant, setDraft, setFeedback, setVerdict, setView, verdictOf } from '../state/store.mjs'
import { button, choice, copyText, drawing, h, redraw, toast } from './dom.mjs'
import { downloadArtwork } from './download.mjs'
import { compareButton, favoriteButton, rate, rejectButton, starButtons, toggleFavorite, toggleRejected } from './verdict.mjs'

export const PIXEL_SIZES = [16, 24, 32, 48, 64, 128, 256]

// Hvordan scenen er stilt inn. Gjelder mens man blar, men er ikke verdt å huske til neste gang.
const settings = { shown: 'adjusted', part: 'symbol', white: false, filled: false, size: 1024 }

/** Naboene i galleriet slik det er filtrert nå. Et forslag utenfor filteret blar blant alle. */
function neighbours(id) {
  const visible = visibleEntries()
  const list = visible.some((entry) => entry.id === id) ? visible : allEntries()
  const index = list.findIndex((entry) => entry.id === id)
  return { index, count: list.length, previous: list.at(index - 1), next: list[(index + 1) % list.length] }
}

const open = (id) => { location.hash = `#/forslag/${id}` }

/** De faktiske pikselstørrelsene. Tallene er CSS-piksler, som på nettsider og i apper. */
export const pixelRow = (artwork) =>
  PIXEL_SIZES.map((size) =>
    h('figure', { class: 'pixels__item' },
      drawing(inline(artwork), 'pixels__drawing', { style: `width:${size}px;height:${size}px` }),
      h('figcaption', {}, size)))

function controlRow(entry, { key, label, min, max, step, unit }, value) {
  const change = (raw) => {
    const next = Number(raw)
    if (raw === '' || !Number.isFinite(next)) return
    const values = { ...currentValues(entry), [key]: Math.min(max, Math.max(min, next)) }
    settings.shown = settings.shown === 'original' ? 'adjusted' : settings.shown
    setDraft(entry.id, changes(entry.concept, values, entry.base))
  }
  const id = `justering-${key}`
  return h('div', { class: 'control' },
    h('label', { for: id }, label),
    h('input', { id, type: 'range', min, max, step, value, 'data-control': key, 'data-key': `glider:${key}`, oninput: ({ target }) => change(target.value) }),
    h('span', { class: 'control__number' },
      h('input', {
        type: 'number', class: 'field', min, max, step, value, 'aria-label': `${label}, tall`, 'data-control': key, 'data-key': `tall:${key}`,
        oninput: ({ target }) => change(target.value),
        // Et tall utenfor grensene blir stående mens man skriver, og rettes når feltet forlates.
        onchange: ({ target }) => { target.value = currentValues(entry)[key] },
      }),
      unit && h('span', { class: 'control__unit' }, unit)))
}

export function renderDetail(container, id) {
  const entry = entryById(id)
  if (!entry) {
    redraw(container, h('p', { class: 'empty' }, `Fant ikke ${id}. Varianten kan være slettet, eller den ligger i en annen nettleser. `, h('a', { href: '#/galleri' }, 'Til galleriet')))
    return {}
  }
  const { concept } = entry
  const family = families.find((f) => f.id === entry.family)
  const { index, count, previous, next } = neighbours(id)
  const original = originalValues(concept)

  const stage = h('div', { class: 'stage' })
  const contrast = h('div', { class: 'contrast' })
  const pixels = h('div', { class: 'pixels' })
  const adjustActions = h('div', { class: 'row row--wrap' })
  const modeSwitch = h('div', { class: 'stage__mode' })

  /** Tegner alt som følger av verdiene, uten å røre feltene man holder i. */
  function refresh() {
    const values = currentValues(entry)
    const differs = Object.keys(changes(concept, values)).length > 0
    const drafting = Boolean(feedback().drafts[id])
    const shown = differs ? settings.shown : 'adjusted'
    const versions = shown === 'both' ? [['Original', original], ['Justert', values]] : [[null, shown === 'original' ? original : values]]
    const active = versions.at(-1)[1]

    stage.dataset.count = versions.length
    stage.replaceChildren(...versions.map(([caption, v]) =>
      h('figure', { class: 'stage__figure' },
        drawing(inline(primary(concept, v)), concept.wordmark ? 'drawing drawing--word' : 'drawing'),
        concept.wordmark && drawing(inline(symbol(concept, v)), 'drawing drawing--companion'),
        caption && h('figcaption', {}, caption))))

    redraw(modeSwitch, differs && choice('Vis', [['adjusted', entry.isVariant && !drafting ? 'Variant' : 'Justert'], ['original', 'Original'], ['both', 'Side om side']], shown, (value) => {
      settings.shown = value
      refresh()
    }))

    contrast.replaceChildren(...['light', 'dark'].map((ground) =>
      h('div', { class: `ground ground--${ground}` },
        drawing(inline(symbol(concept, active))),
        drawing(inline(withName(concept, active)), 'drawing drawing--name'))))
    pixels.replaceChildren(...['light', 'dark'].map((ground) => h('div', { class: `pixels__row ground--${ground}` }, pixelRow(symbol(concept, active)))))

    for (const field of container.querySelectorAll('[data-control]')) {
      if (field !== document.activeElement || field.type === 'range') field.value = values[field.dataset.control]
    }

    redraw(adjustActions,
      button({ text: 'Lagre som variant', class: 'button--primary', disabled: !drafting, 'data-key': 'lagre', onclick: saveVariant }),
      button({ icon: 'reset', text: 'Nullstill', disabled: !drafting, 'data-key': 'nullstill', onclick: reset }),
      button({ icon: 'copy', text: 'Kopier verdier', 'data-key': 'kopier', onclick: copyValues }))
  }

  function saveVariant() {
    const variant = addVariant(concept.id, currentValues(entry))
    setDraft(id, null)
    settings.shown = 'adjusted'
    toast(`Lagret som ${variant.id}. Originalen er uendret.`)
    open(variant.id)
  }

  function reset() {
    const draft = feedback().drafts[id]
    setDraft(id, null)
    toast('Justeringene er nullstilt', { text: 'Angre', run: () => setDraft(id, draft) })
  }

  function copyValues() {
    const values = currentValues(entry)
    const summary = describeChanges(concept, values)
    copyText(`${id} ${concept.name}\n${JSON.stringify(values)}${summary.length ? `\nEndret fra originalen: ${summary.join('; ')}` : ''}\n`, 'Verdiene er kopiert')
  }

  function deleteVariant() {
    const before = feedback()
    removeVariant(id)
    toast(`${id} er slettet`, { text: 'Angre', run: () => { setFeedback(before); open(id) } })
    open(concept.id)
  }

  const download = (format) => {
    const values = settings.shown === 'original' ? original : currentValues(entry)
    const artwork = settings.part === 'symbol' ? symbol(concept, values) : withName(concept, values)
    const adjusted = !entry.isVariant && Object.keys(changes(concept, values)).length > 0
    const name = ['slaids', id, adjusted && 'justert', settings.part === 'symbol' ? 'symbol' : concept.wordmark ? 'ordmerke' : 'med-navn'].filter(Boolean).join('-')
    downloadArtwork(artwork, { ...settings, name, format, title: `Slaids – ${id} ${concept.name}` }).catch(({ message }) => toast(message))
  }

  const verdict = verdictOf(id)
  const partOptions = [['symbol', 'Symbol'], ['name', concept.wordmark ? 'Ordmerke' : 'Med navn']]

  redraw(container,
    h('div', { class: 'detail' },
      h('nav', { class: 'detail__bar', 'aria-label': 'Bla mellom forslag' },
        h('a', { class: 'button', href: '#/galleri', 'data-key': 'tilbake' }, 'Til galleriet'),
        h('span', { class: 'detail__count' }, `${index + 1} av ${count}`),
        h('div', { class: 'row' },
          button({ icon: 'left', label: `Forrige: ${previous.id} ${previous.name}`, 'data-key': 'forrige', onclick: () => open(previous.id) }),
          button({ icon: 'right', label: `Neste: ${next.id} ${next.name}`, 'data-key': 'neste', onclick: () => open(next.id) }))),

      h('div', { class: 'detail__main' },
        h('section', { class: 'detail__stage', 'aria-label': 'Forhåndsvisning' }, stage, modeSwitch),
        h('section', { 'aria-label': 'Svart på hvitt og hvitt på svart' }, contrast),
        h('section', {},
          h('h2', {}, 'Faktiske størrelser'),
          h('div', { class: 'pixels__scroll', tabindex: 0, role: 'group', 'aria-label': 'Symbolet fra 16 til 256 piksler' }, pixels),
          h('a', { class: 'link', href: '#/omgivelser', onclick: () => setView({ surroundings: id }) }, 'Se det i nettleserfane, på mobil og i Slaids'))),

      h('div', { class: 'detail__side' },
        h('header', { class: 'detail__head' },
          h('p', { class: 'detail__family' }, h('span', { class: 'id' }, id), ` ${family.name}`),
          h('h1', {}, concept.name),
          entry.isVariant && h('p', { class: 'hint' }, `Variant av ${concept.id}. ${describeChanges(concept, entry.base).join('. ')}`),
          h('p', { class: 'detail__idea' }, concept.idea)),

        h('section', { class: 'panel' },
          h('div', { class: 'row row--between' }, starButtons(id), h('div', { class: 'row' }, compareButton(id), favoriteButton(id))),
          h('label', { class: 'stack' }, h('span', { class: 'label' }, 'Kommentar'),
            h('textarea', { class: 'field', rows: 3, 'data-key': 'kommentar', placeholder: 'Hva fungerer? Hva bør endres?', value: verdict.comment ?? '', oninput: ({ target }) => setVerdict(id, { comment: target.value }) })),
          h('div', { class: 'row row--wrap' }, rejectButton(id, verdict.rejected ? 'Forkastet' : 'Forkast'),
            entry.isVariant && button({ icon: 'trash', text: 'Slett variant', onclick: deleteVariant }))),

        h('section', { class: 'panel' },
          h('h2', {}, 'Juster'),
          concept.controls.map((control) => controlRow(entry, control, currentValues(entry)[control.key])),
          adjustActions),

        h('section', { class: 'panel' },
          h('h2', {}, 'Vurdering av designet'),
          h('dl', { class: 'assessment' }, h('dt', {}, 'Styrker'), h('dd', {}, concept.strengths), h('dt', {}, 'Mulige svakheter'), h('dd', {}, concept.weaknesses))),

        h('section', { class: 'panel' },
          h('h2', {}, 'Last ned'),
          h('div', { class: 'row row--wrap' },
            choice('Tegning', partOptions, settings.part, (value) => { settings.part = value; renderDetail(container, id) }),
            choice('Farge', [[false, 'Svart'], [true, 'Hvit']], settings.white, (value) => { settings.white = value; renderDetail(container, id) })),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: settings.filled, onchange: ({ target }) => { settings.filled = target.checked } }), 'Med bakgrunn'),
          h('div', { class: 'row row--wrap' },
            button({ icon: 'down', text: 'SVG', onclick: () => download('svg') }),
            button({ icon: 'down', text: 'PNG', onclick: () => download('png') }),
            h('label', { class: 'inline' }, 'PNG-bredde',
              h('select', { class: 'field', onchange: ({ target }) => { settings.size = Number(target.value) } },
                [256, 512, 1024, 2048].map((size) => h('option', { value: size, selected: size === settings.size }, `${size} px`)))))),
        h('p', { class: 'hint hint--keys' }, 'Tastatur: piltastene blar, F er favoritt, 1–5 gir stjerner, X forkaster.'))))
  refresh()
  return { refresh, keys: { ArrowLeft: () => open(previous.id), ArrowRight: () => open(next.id), f: () => toggleFavorite(id), x: () => toggleRejected(id), Escape: () => { location.hash = '#/galleri' }, ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [n, () => rate(id, n)])) } }
}
