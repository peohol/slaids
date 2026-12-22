/** «Alle elementer»: hele hierarkiet, også det som er skjult, utenfor sliden eller vanskelig å treffe. */

import { Icon } from '../../../../src/ui/components/Icon'
import type { IconName } from '../../../../src/ui/components/Icon'
import { elementsOf, pathTo } from '../model/elements'
import { opacityOf, shownOpacity, stateOf } from '../model/keyframes'
import type { ElementDef, ElementKind, ElementState } from '../model/types'
import { framesOf, slideOf, usePrototype } from '../store'

const ICONS: Record<ElementKind, IconName> = {
  group: 'zones',
  title: 'heading',
  'title-text': 'text',
  card: 'card-titled',
  container: 'container',
  image: 'image',
  video: 'video',
  panel: 'heading',
  'panel-text': 'text',
  body: 'card',
  field: 'text',
  caption: 'text',
}

/** Det som skiller elementet fra slik det ellers ser ut, i få ord. */
function status(state: ElementState): string {
  const parts: string[] = []
  if (state.opacity === 0) parts.push('skjult')
  else if (state.opacity !== undefined) parts.push(`${state.opacity} %`)
  if (state.edge) parts.push('utenfor')
  else if (state.x || state.y) parts.push('flyttet')
  if (state.panel) parts.push('nede')
  if (state.text) parts.push('uskrevet')
  if (state.align) parts.push('justert')
  if (state.timing) parts.push('egen tid')
  return parts.join(' · ')
}

export function ElementsPanel() {
  const slide = usePrototype(slideOf)
  const keyframe = usePrototype((state) => framesOf(state)[state.index])
  const selection = usePrototype((state) => state.selection)
  const select = usePrototype((state) => state.select)
  const toggle = usePrototype((state) => state.toggle)
  const set = usePrototype((state) => state.set)
  const setValues = usePrototype((state) => state.setValues)
  const tree = elementsOf(slide)

  const row = (element: ElementDef) => {
    const hidden = opacityOf(keyframe, element.id) === 0
    const covered = !hidden && shownOpacity(keyframe, tree, element.id) === 0
    const text = status(stateOf(keyframe, element.id))
    return (
      <li key={element.id} className="kf-row" data-selected={selection.includes(element.id) || undefined} data-dim={hidden || covered || undefined}>
        <button
          type="button"
          className="kf-row__main"
          style={{ paddingLeft: 8 + (pathTo(tree, element.id).length - 1) * 14 }}
          aria-pressed={selection.includes(element.id)}
          data-testid="element-row"
          data-element-id={element.id}
          onPointerEnter={() => set({ pointed: element.id })}
          onPointerLeave={() => set({ pointed: null })}
          onClick={(event) => (event.shiftKey ? toggle(element.id) : select([element.id]))}
        >
          <Icon name={ICONS[element.kind]} size={13} />
          <span className="kf-row__label">{element.label}</span>
          <span className="kf-row__status">{text}</span>
        </button>
        <button
          type="button"
          className="kf-row__eye"
          aria-label={hidden ? `Vis ${element.label}` : `Skjul ${element.label}`}
          title={hidden ? 'Vis' : 'Skjul'}
          aria-pressed={!hidden}
          onClick={() => setValues('opacity', new Map([[element.id, { opacity: hidden ? 100 : 0 }]]))}
        >
          <Icon name="eye" size={13} />
        </button>
      </li>
    )
  }

  return (
    <aside className="inspector kf-elements" aria-label="Alle elementer">
      <h2 className="inspector__heading">Alle elementer</h2>
      <ul>{[...tree.values()].map(row)}</ul>
      <p className="hint">Shift-klikk velger flere, her og på sliden.</p>
    </aside>
  )
}
