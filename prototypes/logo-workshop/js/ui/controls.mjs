/* Glider med tallfelt, kommentarfelt og nedlasting, felles for forslagene og for farge og skrift. */
import { setVerdict, verdictOf } from '../state/store.mjs'
import { button, h } from './dom.mjs'

/** `read` gir verdien som gjelder nå, så tallfeltet kan rettes når det forlates. */
export function sliderRow({ key, label, min, max, step, unit }, read, onChange) {
  const change = (raw) => {
    const next = Number(raw)
    if (raw !== '' && Number.isFinite(next)) onChange(key, Math.min(max, Math.max(min, next)))
  }
  const id = `justering-${key}`
  return h('div', { class: 'control' },
    h('label', { for: id }, label),
    h('input', { id, type: 'range', min, max, step, value: read(key), 'data-control': key, 'data-key': `glider:${key}`, oninput: ({ target }) => change(target.value) }),
    h('span', { class: 'control__number' },
      h('input', {
        type: 'number', class: 'field', min, max, step, value: read(key), 'aria-label': `${label}, tall`, 'data-control': key, 'data-key': `tall:${key}`,
        oninput: ({ target }) => change(target.value),
        // Et tall utenfor grensene blir stående mens man skriver, og rettes når feltet forlates.
        onchange: ({ target }) => { target.value = read(key) },
      }),
      unit && h('span', { class: 'control__unit' }, unit)))
}

/** Oppdaterer alle glidere og tallfelt, bortsett fra tallet man er i ferd med å skrive. */
export function syncSliders(container, read) {
  for (const field of container.querySelectorAll('[data-control]')) {
    if (field !== document.activeElement || field.type === 'range') field.value = read(field.dataset.control)
  }
}

export const commentField = (id, label = 'Kommentar') =>
  h('label', { class: 'stack' }, h('span', { class: 'label' }, label),
    h('textarea', { class: 'field', rows: 3, 'data-key': `kommentar:${id}`, placeholder: 'Hva fungerer? Hva bør endres?', value: verdictOf(id).comment ?? '', oninput: ({ target }) => setVerdict(id, { comment: target.value }) }))

/** `settings` har `filled` og `size`, og huskes av den som kaller. */
export const downloadRow = (settings, download) => [
  h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: settings.filled, onchange: ({ target }) => { settings.filled = target.checked } }), 'Med bakgrunn'),
  h('div', { class: 'row row--wrap' },
    button({ icon: 'down', text: 'SVG', onclick: () => download('svg') }),
    button({ icon: 'down', text: 'PNG', onclick: () => download('png') }),
    h('label', { class: 'inline' }, 'PNG-bredde',
      h('select', { class: 'field', onchange: ({ target }) => { settings.size = Number(target.value) } },
        [256, 512, 1024, 2048].map((size) => h('option', { value: size, selected: size === settings.size }, `${size} px`))))),
]
