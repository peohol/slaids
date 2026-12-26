/* Små hjelpere for å bygge siden uten rammeverk. */

/**
 * Lager et element. Egenskaper som begynner med `on` blir hendelser, `html`
 * settes som innhold (bare for vår egen SVG), resten blir attributter.
 * `false`, `null` og `undefined` utelates; `true` gir et tomt attributt.
 */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === false || value == null) continue
    if (key.startsWith('on')) element.addEventListener(key.slice(2).toLowerCase(), value)
    else if (key === 'html') element.innerHTML = value
    else if (key === 'value') element.value = value
    else if (key === 'style') element.style.cssText = value
    else element.setAttribute(key, value === true ? '' : value)
  }
  element.append(...children.flat(Infinity).filter((child) => child !== false && child != null))
  return element
}

const ICONS = {
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z"/>',
  star: '<path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8Z"/>',
  compare: '<path d="M4 5h6.5v14H4zM13.5 5H20v14h-6.5z"/>',
  reject: '<circle cx="12" cy="12" r="8"/><path d="m6.5 6.5 11 11"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  left: '<path d="m14.5 5-7 7 7 7"/>',
  right: '<path d="m9.5 5 7 7-7 7"/>',
  copy: '<path d="M9 9h11v11H9z"/><path d="M15 9V4H4v11h5"/>',
  down: '<path d="M12 4v11m-5-4.5 5 5 5-5M5 20h14"/>',
  up: '<path d="M12 16V5m-5 4.5 5-5 5 5M5 20h14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  reset: '<path d="M5 5v5h5"/><path d="M5.5 10a7.5 7.5 0 1 1-1 4"/>',
  trash: '<path d="M5 7h14M10 7V4.5h4V7m-7.5 0 .8 12.5h9.4L17.5 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
}

export const icon = (name) =>
  h('span', {
    class: 'icon',
    'aria-hidden': 'true',
    html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`,
  })

/** Knapp med ikon, tekst eller begge. Uten synlig tekst er `label` navnet for skjermlesere. */
export const button = ({ icon: name, text, label, class: extra = '', ...props }) =>
  h('button', { type: 'button', class: `button ${text ? '' : 'button--icon'} ${extra}`, 'aria-label': text ? null : label, title: label ?? null, ...props }, name && icon(name), text)

/** Et valg mellom noen få alternativer. */
export const choice = (legend, options, selected, onSelect) =>
  h('div', { class: 'choice', role: 'group', 'aria-label': legend },
    options.map(([value, text]) =>
      h('button', {
        type: 'button',
        'data-key': `${legend}:${value}`,
        'aria-pressed': String(value === selected),
        onclick: () => onSelect(value),
      }, text)))

export const drawing = (svg, className = 'drawing', props = {}) => h('div', { class: className, html: svg, ...props })

/**
 * Bytter innholdet i `container` og gir fokus tilbake til samme kontroll, så
 * tastaturet ikke mister plassen sin når visningen tegnes på nytt.
 */
export function redraw(container, ...children) {
  const key = container.contains(document.activeElement) ? document.activeElement.dataset.key : null
  container.replaceChildren(...children.flat(Infinity).filter(Boolean))
  if (key) container.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true })
}

let hideToast
/** Kort beskjed nederst på siden, med mulighet for å angre. */
export function toast(message, action) {
  const region = document.getElementById('toast')
  clearTimeout(hideToast)
  const dismiss = () => region.replaceChildren()
  region.replaceChildren(
    h('div', { class: 'toast' }, h('span', {}, message),
      action && h('button', { type: 'button', class: 'toast__action', onclick: () => { action.run(); dismiss() } }, action.text)),
  )
  hideToast = setTimeout(dismiss, action ? 9000 : 4000)
}

/** Kopierer tekst. Når nettleseren sier nei, vises teksten ferdig markert i stedet. */
export async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text)
    toast(done)
  } catch {
    const area = h('textarea', { class: 'field copy__text', readonly: true, rows: 14, 'aria-label': 'Tekst å kopiere' })
    area.value = text
    const dialog = h('dialog', { class: 'copy', onclose: () => dialog.remove() },
      h('p', {}, 'Nettleseren slapp ikke til utklippstavlen. Teksten er markert, så du kan kopiere den herfra.'),
      area,
      button({ text: 'Lukk', onclick: () => dialog.close() }))
    document.body.append(dialog)
    dialog.showModal()
    area.select()
  }
}
