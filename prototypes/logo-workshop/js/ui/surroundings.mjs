/*
 * Realistiske omgivelser: selvstendige modeller av steder logoen skal stå.
 * Mål og farger i Slaids-modellene er hentet fra appens `global.css`, men
 * ingenting her deler kode med appen.
 */
import { inline, symbol, withName } from '../render.mjs'
import { allEntries, changes, currentValues, entryById } from '../state/entries.mjs'
import { setView, view } from '../state/store.mjs'
import { button, drawing, h, redraw } from './dom.mjs'
import { pixelRow } from './detail.mjs'

const scene = (title, className, ...content) =>
  h('section', { class: `scene ${className}` }, h('h2', {}, title), ...content)

const tab = (art, title, active) =>
  h('div', { class: active ? 'browser__tab browser__tab--active' : 'browser__tab' }, art, h('span', {}, title), active && h('span', { class: 'browser__close' }, '×'))

const browser = (mark, ground) =>
  h('div', { class: `browser browser--${ground}` },
    h('div', { class: 'browser__tabs' },
      tab(h('span', { class: 'browser__other' }), 'Innboks'),
      tab(drawing(mark, 'browser__favicon'), 'Kvartalsrapport – Slaids', true),
      tab(h('span', { class: 'browser__other browser__other--round' }), 'Kalender')),
    h('div', { class: 'browser__address' }, h('span', { class: 'browser__field' }, 'slaids.no')))

const appIcon = (content, name, className = '') =>
  h('div', { class: 'phone__app' }, h('div', { class: `phone__icon ${className}` }, content), h('span', {}, name))

/** `icons` er app-ikonene: innhold og klasse. */
const phone = (icons) => {
  const others = ['Kart', 'Kamera', 'Vær', 'Notater', 'Musikk', 'Bank', 'Reise', 'Helse', 'Bilder', 'Klokke']
  const icon = (i) => appIcon(drawing(icons[i].svg), 'Slaids', icons[i].className)
  const filler = (name, i) => appIcon(null, name, `phone__icon--other phone__icon--${i % 5}`)
  return h('div', { class: 'phone' },
    h('div', { class: 'phone__status' }, h('span', {}, '09:41'), h('span', {}, '5G')),
    h('div', { class: 'phone__grid' },
      others.slice(0, 5).map(filler),
      icon(0),
      others.slice(5, 9).map(filler),
      icon(1),
      others.slice(9).map(filler)))
}

const login = (name, ground) =>
  h('div', { class: `app app--${ground} login` },
    h('div', { class: 'login__card' },
      drawing(name, 'login__logo'),
      h('p', { class: 'login__text' }, 'Logg inn med e-postadressen din. Vi sender deg en kode – du trenger ikke passord.'),
      h('span', { class: 'login__label' }, 'E-postadresse'),
      h('span', { class: 'login__field' }, 'navn@eksempel.no'),
      h('span', { class: 'login__button' }, 'Send kode')))

const glyph = (paths) =>
  h('span', { class: 'app__glyph', html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>` })

const editor = (mark, ground) =>
  h('div', { class: `app app--${ground} editor` },
    h('div', { class: 'editor__bar' },
      drawing(mark, 'editor__logo'),
      h('div', { class: 'editor__title' }, h('strong', {}, 'Kvartalsrapport'), h('span', {}, 'Lagret')),
      h('div', { class: 'editor__modes' },
        h('span', { class: 'editor__mode editor__mode--on' }, glyph('<path d="M5 6V5h14v1M12 5v14M9.5 19h5"/>'), 'Innhold'),
        h('span', { class: 'editor__mode' }, glyph('<path d="M4 5h16v14H4zM12 5v14M4 12h8"/>'), 'Soner')),
      h('span', { class: 'editor__tool' }, glyph('<path d="M9 7 5 11l4 4M5 11h9a5 5 0 0 1 5 5v1"/>')),
      h('span', { class: 'editor__space' }),
      h('span', { class: 'editor__show' }, glyph('<path d="M8 5.5v13l10-6.5z"/>'), 'Vis')),
    h('div', { class: 'editor__body' },
      h('div', { class: 'editor__film' }, [1, 2, 3].map((n) => h('div', { class: n === 1 ? 'editor__thumb editor__thumb--on' : 'editor__thumb' }))),
      h('div', { class: 'editor__slide' }, h('i', {}), h('b', {}), h('b', {}), h('b', {}))))

const website = (name, mark) =>
  h('div', { class: 'site' },
    h('div', { class: 'site__top' }, drawing(name, 'site__logo'), h('span', { class: 'site__links' }, h('span', {}, 'Produkt'), h('span', {}, 'Eksempler'), h('span', {}, 'Logg inn'))),
    h('div', { class: 'site__hero' },
      h('div', {}, h('p', { class: 'site__title' }, 'Presentasjoner med orden i sonene'), h('p', {}, 'Du velger innholdet. Avstandene stemmer alltid.'), h('span', { class: 'site__button' }, 'Kom i gang')),
      drawing(mark, 'site__mark')))

/**
 * Alle stedene, med tegninger for lys og mørk grunn.
 *
 * @param {{ mark: { light: string, dark: string }, name: { light: string, dark: string }, icons: { svg: string, className: string }[] }} art  Ferdig SVG
 */
export const scenes = ({ mark, name, icons }, ...more) =>
  h('div', { class: 'scenes' },
    scene('Nettleserfane', 'scene--wide', browser(mark.light, 'light'), browser(mark.dark, 'dark')),
    scene('Slaids: verktøylinje', 'scene--wide', editor(mark.dark, 'dark'), editor(mark.light, 'light')),
    scene('Slaids: innlogging', '', h('div', { class: 'pair' }, login(name.dark, 'dark'), login(name.light, 'light'))),
    scene('Mobilens hjemskjerm', '', phone(icons)),
    scene('Nettside', 'scene--wide', website(name.light, mark.light)),
    more)

/** Faktiske størrelser på lys og mørk grunn. */
export const sizesScene = (artworkOn) =>
  scene('Faktiske størrelser', 'scene--wide',
    h('div', { class: 'pixels__scroll', tabindex: 0, role: 'group', 'aria-label': 'Symbolet fra 16 til 256 piksler' },
      h('div', { class: 'pixels' }, ['light', 'dark'].map((ground) => h('div', { class: `pixels__row ground--${ground}` }, pixelRow(artworkOn(ground)))))))

export function renderSurroundings(container) {
  const entries = allEntries()
  const entry = entryById(view().surroundings) ?? entries[0]
  const index = entries.findIndex(({ id }) => id === entry.id)
  const step = (by) => setView({ surroundings: entries[(index + by + entries.length) % entries.length].id })
  // Påbegynte justeringer følger med hit, så man kan prøve dem før de lagres.
  const values = currentValues(entry)
  const adjusted = Object.keys(changes(entry.concept, values, entry.base)).length > 0
  const artwork = symbol(entry.concept, values)
  const mark = inline(artwork)
  const name = inline(withName(entry.concept, values))

  redraw(container,
    h('div', { class: 'toolbar' },
      h('div', { class: 'toolbar__filters' },
        button({ icon: 'left', label: 'Forrige forslag', 'data-key': 'forrige', onclick: () => step(-1) }),
        h('select', { class: 'field', 'aria-label': 'Forslag', 'data-key': 'velg', onchange: ({ target }) => setView({ surroundings: target.value }) },
          entries.map((e) => h('option', { value: e.id, selected: e.id === entry.id }, `${e.id} ${e.name}`))),
        button({ icon: 'right', label: 'Neste forslag', 'data-key': 'neste', onclick: () => step(1) }),
        h('a', { class: 'link', href: `#/forslag/${entry.id}` }, 'Åpne og juster'),
        adjusted && h('span', { class: 'hint' }, 'Vises med justeringene du ikke har lagret'))),
    scenes({
      mark: { light: mark, dark: mark },
      name: { light: name, dark: name },
      icons: ['black', 'white'].map((color) => ({ svg: mark, className: `phone__icon--${color}` })),
    }, sizesScene(() => artwork)))
  return { keys: { ArrowLeft: () => step(-1), ArrowRight: () => step(1) } }
}
