/**
 * «Alle elementer» (§ 24.2 J): hele hierarkiet på sliden, også det som er
 * skjult, ligger utenfor eller er vanskelig å treffe. Tar inspektørens plass
 * mens nøkkelbildene redigeres; på en kompakt flate er den en gruppe i den.
 */

import { useEffect } from 'react'
import type { SlideElement } from '../../../domain/keyframes/elements'
import { levelOf, propertyOwner } from '../../../domain/keyframes/levels'
import type { ElementId, ElementPose, Keyframe, SlidePose } from '../../../domain/keyframes/types'
import { collectLeaves } from '../../../domain/layout'
import type { Slide, ZoneContentKind } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'
import { Icon, type IconName } from '../../components/Icon'
import { CONTENT_KIND_ICONS } from '../contentKinds'
import { InspectorHeader, InspectorPanel } from '../InspectorParts'
import { ThemeGroup } from '../theme/ThemeGroup'
import { useThemeShell } from '../theme/themeWorkspaceContext'
import { shiftPressSelection } from './hitTest'
import { levelMotion, pathTo, valuesCommand } from './keyframeEdits'
import { useKeyframeWorkspace } from './keyframeWorkspaceStore'
import { useKeyframeEditing, type KeyframeEditing } from './useKeyframeEditing'

const PART_ICONS: Readonly<Record<Exclude<SlideElement['kind'], 'content'>, IconName>> = {
  group: 'zones',
  title: 'heading',
  'section-title': 'heading',
  'section-subtitle': 'heading',
  'title-text': 'text',
  'card-title': 'heading',
  'card-title-text': 'text',
  'card-body': 'card',
  field: 'text',
  caption: 'text',
}

function contentKinds(slide: Slide): ReadonlyMap<string, ZoneContentKind> {
  if (slide.kind !== 'content') return new Map()
  return new Map(collectLeaves(slide.root).flatMap(({ content }) => (content ? [[content.id, content.kind]] : [])))
}

/** Verdiene på et nivå, hver lest der den bæres. */
function levelPose(level: readonly SlideElement[], pose: SlidePose) {
  return <P extends keyof ElementPose>(property: P): ElementPose[P] | undefined => {
    const owner = propertyOwner(level, property)
    return owner && pose.get(owner.id)?.[property]
  }
}

/** Det som skiller nivået fra slik det ellers ser ut, i få ord. */
export function levelStatus(level: readonly SlideElement[], pose: SlidePose, keyframe: Keyframe | null): string {
  const value = levelPose(level, pose)
  const opacity = value('opacity') ?? 1
  const offset = [value('x') ?? 0, value('y') ?? 0]
  return [
    opacity === 0 ? 'skjult' : opacity < 1 && `${Math.round(opacity * 100)} %`,
    offset.some((at) => typeof at === 'string') ? 'utenfor' : offset.some((at) => at !== 0) && 'flyttet',
    value('panel') === 'down' && 'nede',
    value('written') === false && 'uskrevet',
    (value('align') ?? null) !== null && 'justert',
    keyframe && levelMotion(level, keyframe).own && 'egen tid',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Listen i inspektørens plass. */
export function ElementsPanel() {
  const editing = useKeyframeEditing()
  if (!editing) return null
  return (
    <InspectorPanel>
      <InspectorHeader icon="zones" title="Alle elementer" detail="Shift-klikk velger flere, her og på sliden." />
      <ElementsList editing={editing} />
    </InspectorPanel>
  )
}

/** Listen i arbeidsflaten, der det ikke er plass til en inspektør ved siden av sliden. */
export function ElementsGroup({ editing }: { editing: KeyframeEditing }) {
  if (useThemeShell() !== 'compact') return null
  return (
    <ThemeGroup id="keyframe-elements" title="Alle elementer">
      <ElementsList editing={editing} />
    </ThemeGroup>
  )
}

function ElementsList({ editing }: { editing: KeyframeEditing }) {
  const { slide, elements, pose, keyframe, target } = editing
  const run = useEditorStore((state) => state.run)
  const selection = useKeyframeWorkspace((state) => state.selection)
  const select = useKeyframeWorkspace((state) => state.select)
  const point = useKeyframeWorkspace((state) => state.point)
  useEffect(() => () => point(null), [point])
  const kinds = contentKinds(slide)
  const invisible = new Set<ElementId>()

  return (
    <ul className="kf-elements" data-testid="keyframe-elements">
      {elements.map((element) => {
        const level = levelOf(elements, element.id)
        const own = propertyOwner(level, 'opacity')
        const hidden = own !== undefined && pose.get(own.id)?.opacity === 0
        // Barna kommer alltid etter det de ligger i.
        if (hidden || invisible.has(element.parentId ?? '')) invisible.add(element.id)
        if (element.sameAs !== null) return null
        const { id, name, kind, contentId } = element
        const selected = selection.includes(id)
        return (
          <li key={id} className="kf-row" data-selected={selected ? '' : undefined} data-dim={invisible.has(id) ? '' : undefined}>
            <button
              type="button"
              className="kf-row__main"
              style={{ '--kf-depth': pathTo(elements, id).length - 1 } as React.CSSProperties}
              aria-pressed={selected}
              data-testid="keyframe-element"
              data-target={id}
              onPointerEnter={() => point(id)}
              onPointerLeave={() => point(null)}
              onClick={(event) => select(event.shiftKey ? shiftPressSelection([id], selection) : [id])}
            >
              <Icon name={kind === 'content' ? CONTENT_KIND_ICONS[kinds.get(contentId ?? '') ?? 'untitled-card'] : PART_ICONS[kind]} size={13} />
              <span className="kf-row__label">{name}</span>
              <span className="kf-row__status">{levelStatus(level, pose, keyframe)}</span>
            </button>
            {own && (
              <button
                type="button"
                className="kf-row__eye"
                aria-label={hidden ? `Vis ${name}` : `Skjul ${name}`}
                title={hidden ? 'Vis' : 'Skjul'}
                data-hidden={hidden ? '' : undefined}
                data-testid="keyframe-element-eye"
                data-target={id}
                onClick={() => run(hidden ? 'Vis' : 'Skjul', valuesCommand(target, { [own.id]: { opacity: hidden ? 1 : 0 } }))}
              >
                <Icon name="eye" size={13} />
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
