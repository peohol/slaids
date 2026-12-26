/* Oppstart, adresser og toppmeny. Hver visning tegner seg selv i `main`. */
import { concepts, families } from './concepts/index.mjs'
import { fromJson, merge, toJson, toMarkdown } from './state/exchange.mjs'
import { canStore, feedback, setFeedback, setView, subscribe, view } from './state/store.mjs'
import { renderCompare } from './ui/compare.mjs'
import { renderDetail } from './ui/detail.mjs'
import { button, copyText, h, icon, redraw, toast } from './ui/dom.mjs'
import { saveFile } from './ui/download.mjs'
import { renderGallery } from './ui/gallery.mjs'
import { renderProfile } from './ui/profile.mjs'
import { renderSurroundings } from './ui/surroundings.mjs'

const main = document.querySelector('main')
const header = document.querySelector('header')

const TABS = [
  ['galleri', 'Galleri', renderGallery],
  ['sammenlign', 'Sammenlign', renderCompare],
  ['omgivelser', 'Omgivelser', renderSurroundings],
  ['profil', 'Farge og skrift', renderProfile],
]

const route = () => {
  const [page = 'galleri', id] = decodeURIComponent(location.hash).replace(/^#\//, '').split('/')
  return page === 'forslag' && id ? { page, id } : { page: TABS.some(([key]) => key === page) ? page : 'galleri' }
}

/** `#/galleri/G` åpner galleriet med bare den familien, så en lenke kan peke på en ny runde. */
function applyLinkedFamily() {
  const [, linked] = location.hash.match(/^#\/galleri\/(.+)$/) ?? []
  if (!linked) return
  history.replaceState(null, '', '#/galleri')
  if (families.some(({ id }) => id === linked)) setView({ family: linked, onlyFavorites: false })
}

const fileStamp = () => new Date().toISOString().slice(0, 10)
const exportFeedback = () => saveFile(new Blob([toJson(feedback())], { type: 'application/json' }), `slaids-logoverksted-${fileStamp()}.json`)

async function importFeedback({ target }) {
  const [chosen] = target.files
  // Nullstilles, så samme fil kan velges på nytt.
  if (!chosen) return
  try {
    const { feedback: incoming, unknown } = fromJson(await chosen.text())
    const before = feedback()
    setFeedback(merge(before, incoming))
    const count = Object.keys(incoming.verdicts).length
    toast(
      `Hentet ${count} ${count === 1 ? 'vurdering' : 'vurderinger'} og ${incoming.variants.length} ${incoming.variants.length === 1 ? 'variant' : 'varianter'}.${unknown ? ` ${unknown} gjaldt forslag som ikke finnes her, og er utelatt.` : ''}`,
      { text: 'Angre', run: () => setFeedback(before) },
    )
  } catch (error) {
    toast(error.message)
  }
  target.value = ''
}

function renderHeader() {
  const { page } = route()
  const { dark, compare } = view()
  redraw(header,
    h('a', { class: 'brand', href: '#/galleri' }, h('strong', {}, 'Logoverksted'), h('span', {}, `Slaids, ${concepts.length} forslag`)),
    h('nav', { class: 'tabs', 'aria-label': 'Visninger' }, TABS.map(([key, text]) =>
      h('a', { href: `#/${key}`, 'data-key': `fane:${key}`, 'aria-current': page === key || (page === 'forslag' && key === 'galleri') ? 'page' : null },
        text, key === 'sammenlign' && compare.length > 0 && h('span', { class: 'badge' }, compare.length)))),
    h('div', { class: 'header__actions' },
      button({ icon: dark ? 'sun' : 'moon', label: dark ? 'Lys bakgrunn' : 'Mørk bakgrunn', 'data-key': 'lys', onclick: () => setView({ dark: !dark }) }),
      button({ icon: 'down', label: 'Eksporter tilbakemeldinger (JSON)', 'data-key': 'eksport', onclick: exportFeedback }),
      h('label', { class: 'button button--icon', title: 'Importer tilbakemeldinger (JSON)' }, icon('up'),
        h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', 'aria-label': 'Importer tilbakemeldinger (JSON)', 'data-key': 'import', onchange: importFeedback })),
      button({ icon: 'copy', text: 'Kopier tilbakemeldinger til Claude', class: 'button--primary header__copy', 'data-key': 'claude', onclick: () => copyText(toMarkdown(feedback()), 'Tilbakemeldingene er kopiert. Lim dem inn i samtalen med Claude.') })))
}

let current = {}

function render() {
  document.documentElement.dataset.theme = view().dark ? 'dark' : 'light'
  renderHeader()
  const { page, id } = route()
  document.title = page === 'forslag' ? `${id} – Logoverksted` : 'Logoverksted – Slaids'
  current = (page === 'forslag' ? renderDetail(main, id) : TABS.find(([key]) => key === page)[2](main)) ?? {}
}

let warned = false
subscribe((change) => {
  // Mens man skriver eller drar i en glider, tegnes bare det som følger av endringen.
  if (change === 'comment') return
  if (change === 'draft' && current.refresh) current.refresh()
  else render()
  if (!canStore() && !warned) {
    warned = true
    toast('Nettleseren lagrer ikke for dette nettstedet. Eksporter før du lukker fanen.')
  }
})

window.addEventListener('hashchange', () => {
  applyLinkedFamily()
  const fromGallery = main.querySelector('.grid')
  if (fromGallery) galleryScroll = scrollY
  render()
  scrollTo(0, route().page === 'galleri' ? galleryScroll : 0)
})
let galleryScroll = 0

document.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return
  if (event.target.closest('input, textarea, select, dialog, [tabindex="0"]')) return
  const action = current.keys?.[event.key.length === 1 ? event.key.toLowerCase() : event.key]
  if (!action) return
  event.preventDefault()
  action()
})

applyLinkedFamily()
render()
