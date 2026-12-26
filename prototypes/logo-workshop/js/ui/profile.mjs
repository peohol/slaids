/*
 * Farge og skrift: symbolet ligger fast, og man velger palett og skrift til det.
 * Hvert kort viser palettene med valgt skrift og skriftene med valgt palett, så
 * det man ser, alltid er en hel logo.
 */
import {
  blends, colorsOn, completeIdentity, defaultIdentity, describeIdentity, FITS, identityIcon, identityLockup, identityMark, measures, SYMBOL_ID,
} from '../identity/identity.mjs'
import { COLOR_ROLES, contrast, paletteById, palettes, SURFACES } from '../identity/palettes.mjs'
import { LETTERINGS, typefaceById, typefaces, WEIGHTS } from '../identity/typefaces.mjs'
import { inline } from '../render.mjs'
import { currentIdentity, removeIdentity, sameIdentity, saveIdentity, setIdentity } from '../state/profile.mjs'
import { feedback, redrawView, setFeedback, verdictOf } from '../state/store.mjs'
import { commentField, downloadRow, sliderRow, syncSliders } from './controls.mjs'
import { button, choice, copyText, h, redraw, toast } from './dom.mjs'
import { downloadArtwork } from './download.mjs'
import { scenes, sizesScene } from './surroundings.mjs'
import { favoriteButton, rejectButton, starButtons } from './verdict.mjs'

// Gjelder mens siden er åpen, men er ikke verdt å huske til neste gang.
const settings = { surface: 'light', part: 'lockup', filled: false, size: 1024 }

const PARTS = {
  lockup: ['Med navn', 'med-navn', identityLockup],
  mark: ['Symbol', 'symbol', identityMark],
  icon: ['App-ikon', 'app-ikon', identityIcon],
}

/** Under dette er en flate vanskelig å se for mange (WCAG 2.1, 1.4.11). */
const WEAK = 3

export function renderProfile(container) {
  /** Alt som skal tegnes på nytt når noe justeres, uten å røre feltet man holder i. */
  const updates = []
  const live = (element, update) => {
    updates.push(() => update(element))
    update(element)
    return element
  }

  /** En flate i riktig farge med en tegning på. `identityOf` leses på nytt ved hver tegning. */
  const plate = (identityOf, surface, draw, className = '') =>
    live(h('span', { class: `swatch ${className}` }), (element) => {
      const identity = identityOf()
      element.style.background = colorsOn(identity, surface).ground
      element.innerHTML = inline(draw(identity, surface))
    })

  /** Kort man velger ved å trykke på tegningen. */
  const card = ({ id, name, idea, selected, choose, plates, extra }) =>
    h('article', { class: 'card', 'data-rejected': verdictOf(id).rejected ? 'true' : null },
      h('button', { type: 'button', class: 'look', 'aria-pressed': String(selected), 'aria-label': `Velg ${id} ${name}`.trim(), 'data-key': `velg:${id}`, onclick: choose }, plates),
      h('div', { class: 'card__label' },
        h('p', { class: 'card__title' }, h('span', { class: 'id' }, id), h('span', { class: 'card__name' }, name), selected && h('span', { class: 'tag' }, 'Valgt')),
        h('p', { class: 'card__idea' }, idea),
        extra,
        h('div', { class: 'card__actions' }, starButtons(id), h('div', { class: 'row' }, rejectButton(id), favoriteButton(id)))))

  const now = currentIdentity()
  const palette = paletteById(now.palette)
  const typeface = typefaceById(now.typeface)

  function choosePalette(id) {
    const before = currentIdentity()
    setIdentity({ palette: id, colors: undefined, blend: undefined })
    if (id !== before.palette && (before.colors || before.blend !== undefined)) {
      toast('Fargene du hadde endret, er byttet ut', { text: 'Angre', run: () => setIdentity(before) })
    }
  }

  const paletteCard = ({ id, name, idea }) => {
    const identity = () => (id === currentIdentity().palette ? currentIdentity() : completeIdentity({ ...currentIdentity(), palette: id, colors: undefined, blend: undefined }))
    return card({
      id, name, idea, selected: id === now.palette, choose: () => choosePalette(id),
      plates: [
        plate(identity, 'light', identityLockup, 'swatch--wide'),
        plate(identity, 'dark', identityMark),
        plate(identity, 'brand', identityMark),
      ],
    })
  }

  const typefaceCard = ({ id, name, idea }) =>
    card({
      id, name, idea, selected: id === now.typeface, choose: () => setIdentity({ typeface: id }),
      plates: plate(() => ({ ...currentIdentity(), typeface: id }), 'light', identityLockup, 'swatch--wide swatch--tall'),
    })

  function remove(id) {
    const before = feedback()
    removeIdentity(id)
    toast(`${id} er slettet`, { text: 'Angre', run: () => setFeedback(before) })
  }

  const savedCard = ({ id, ...raw }) => {
    const identity = completeIdentity(raw)
    return card({
      id, name: '', idea: `${describeIdentity(identity).join('. ')}.`, selected: sameIdentity(identity, now), choose: () => setFeedback({ ...feedback(), identity }),
      plates: [plate(() => identity, 'light', identityLockup, 'swatch--wide'), plate(() => identity, 'dark', identityMark), plate(() => identity, 'brand', identityMark)],
      extra: [commentField(id), h('div', {}, button({ icon: 'trash', text: 'Slett', 'data-key': `slett:${id}`, onclick: () => remove(id) }))],
    })
  }

  function setColor(role, color) {
    const { colors } = currentIdentity()
    const { surface } = settings
    setIdentity({ colors: { ...colors, [surface]: { ...colors?.[surface], [role]: color } } }, 'draft')
  }

  const colorRow = ([role, label]) =>
    h('label', { class: 'color' },
      live(h('input', { type: 'color', 'data-key': `farge:${role}`, oninput: ({ target }) => setColor(role, target.value) }), (field) => {
        field.value = colorsOn(currentIdentity(), settings.surface)[role]
      }),
      h('span', {}, label),
      live(h('span', { class: 'color__value' }), (element) => {
        const colors = colorsOn(currentIdentity(), settings.surface)
        const ratio = role === 'ground' ? null : contrast(colors[role], colors.ground)
        element.textContent = ratio !== null && ratio < WEAK ? `${colors[role]}, svak mot bakgrunnen` : colors[role]
      }))

  function reset() {
    const before = currentIdentity()
    setIdentity({ ...defaultIdentity, palette: before.palette, typeface: before.typeface, colors: undefined, blend: undefined })
    toast('Justeringene er nullstilt', { text: 'Angre', run: () => setIdentity(before) })
  }

  function save() {
    const { id, isNew } = saveIdentity()
    toast(isNew ? `Lagret som ${id}. Den ligger under «Lagrede kombinasjoner».` : `Kombinasjonen er allerede lagret som ${id}.`)
  }

  function download(format) {
    const identity = currentIdentity()
    const [, stem, draw] = PARTS[settings.part]
    downloadArtwork(draw(identity, settings.surface), {
      name: ['slaids', SYMBOL_ID, identity.palette, identity.typeface, stem, { light: 'for-hvit', dark: 'for-mork', brand: 'merkeflate' }[settings.surface]].join('-'),
      title: 'Slaids',
      background: settings.filled ? colorsOn(identity, settings.surface).ground : null,
      format,
      size: settings.size,
    })
  }

  /** Flaten gjelder både fargefeltene og nedlastingen. */
  const surfaceChoice = (legend) => choice(legend, SURFACES, settings.surface, (value) => { settings.surface = value; redrawView() })
  const saved = feedback().identities
  const inUse = live(h('div', {}), (element) => {
    const identity = currentIdentity()
    const each = (draw) => ({ light: inline(draw(identity, 'light')), dark: inline(draw(identity, 'dark')) })
    element.replaceChildren(scenes({
      mark: each(identityMark),
      name: each(identityLockup),
      icons: ['brand', 'light'].map((surface) => ({ svg: inline(identityIcon(identity, surface)), className: 'phone__icon--full' })),
    }, sizesScene((ground) => identityMark(identity, ground))))
  })

  redraw(container,
    h('div', { class: 'detail profile' },
      h('div', { class: 'detail__main' },
        h('section', { class: 'profile__stage', 'aria-label': 'Forhåndsvisning' },
          SURFACES.map(([surface]) => plate(currentIdentity, surface, identityLockup, surface === 'light' ? 'swatch--wide' : ''))),
        saved.length > 0 && h('section', { class: 'profile__saved' }, h('h2', {}, 'Lagrede kombinasjoner'), h('div', { class: 'grid' }, saved.map(savedCard))),
        h('section', { class: 'profile__choices' }, h('h2', {}, 'Farger'), h('div', { class: 'grid' }, palettes.map(paletteCard))),
        h('section', { class: 'profile__choices' }, h('h2', {}, 'Skrifter'), h('div', { class: 'grid' }, typefaces.map(typefaceCard))),
        h('section', { class: 'profile__use' }, h('h2', {}, 'I bruk'), inUse)),

      h('div', { class: 'detail__side' },
        h('section', { class: 'panel profile__chosen' },
          h('h1', {}, 'Farge og skrift'),
          h('p', {}, `Symbolet er ${SYMBOL_ID}. Trykk på en palett og en skrift, så vises de sammen overalt på siden.`),
          h('p', {}, h('span', { class: 'id' }, palette.id), ` ${palette.name}, `, h('span', { class: 'id' }, typeface.id), ` ${typeface.name}`),
          h('div', { class: 'row row--wrap' },
            button({ text: 'Lagre kombinasjonen', class: 'button--primary', 'data-key': 'lagre', onclick: save }),
            button({ icon: 'copy', text: 'Kopier verdier', 'data-key': 'kopier', onclick: () => copyText(`${describeIdentity(currentIdentity()).join('; ')}\n${JSON.stringify(currentIdentity())}\n`, 'Verdiene er kopiert') }))),

        h('section', { class: 'panel' },
          h('h2', {}, 'Navnet'),
          h('div', { class: 'row row--wrap' },
            choice('Bokstaver', LETTERINGS, now.letters, (letters) => setIdentity({ letters })),
            choice('Vekt', WEIGHTS, now.weight, (weight) => setIdentity({ weight })),
            choice('Navnet mot symbolet', FITS, now.fit, (fit) => setIdentity({ fit }))),
          measures.filter(({ key }) => key !== 'size' || now.fit === 'free').map((measure) => sliderRow(measure, (key) => currentIdentity()[key], (key, value) => setIdentity({ [key]: value }, 'draft')))),

        h('section', { class: 'panel' },
          h('h2', {}, 'Egne farger'),
          surfaceChoice('Flate'),
          COLOR_ROLES.map(colorRow),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: blends(now), 'data-key': 'overgang', onchange: ({ target }) => setIdentity({ blend: target.checked }) }), 'Gradvis overgang mellom de to formene'),
          h('div', {}, button({ icon: 'reset', text: 'Nullstill navn og farger', 'data-key': 'nullstill', onclick: reset }))),

        h('section', { class: 'panel' },
          h('h2', {}, 'Kommentarer'),
          commentField(palette.id, `Til fargene ${palette.id} ${palette.name}`),
          commentField(typeface.id, `Til skriften ${typeface.id} ${typeface.name}`)),

        h('section', { class: 'panel' },
          h('h2', {}, 'Last ned'),
          choice('Tegning', Object.entries(PARTS).map(([key, [text]]) => [key, text]), settings.part, (value) => { settings.part = value; redrawView() }),
          surfaceChoice('Til'),
          downloadRow(settings, download)))))

  return {
    refresh: () => {
      const identity = currentIdentity()
      updates.forEach((update) => update())
      syncSliders(container, (key) => identity[key])
    },
  }
}
