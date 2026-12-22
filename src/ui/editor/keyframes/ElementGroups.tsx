/**
 * Kontrollene for det som er valgt (§ 24.2 D og J): verdiene i det valgte
 * nøkkelbildet, og bevegelsen dit når den er en annen enn nøkkelbildets.
 *
 * Er flere valgt, vises bare egenskapene alle har, og ulike verdier er merket.
 * En endring gjelder bare dette nøkkelbildet; menyen på hver gruppe bruker
 * verdien i flere.
 */

import { useState, type ReactNode } from 'react'
import { KEYFRAME_MAX_DELAY_MS, KEYFRAME_MAX_MS, KEYFRAME_OPACITY_STEP } from '../../../domain/keyframes/model'
import { motionElements } from '../../../domain/keyframes/levels'
import type { ElementMotion, ElementProperty, ElementValues, HorizontalEdge, Keyframe, VerticalEdge } from '../../../domain/keyframes/types'
import type { Changes, KeyframeScope } from '../../../domain/commands'
import type { SlideElement } from '../../../domain/keyframes/elements'
import { useEditorStore } from '../../../state/store'
import { NumberField } from '../../components/gradient/NumberField'
import { MenuButton } from '../../components/MenuButton'
import { ThemeGroup } from '../theme/ThemeGroup'
import { DraftSlider, DurationControl, EasingPicker, MIXED, Note, SecondsField, Segmented } from './controls'
import {
  common,
  currentValues,
  forEach,
  levelMotion,
  motionCommand,
  ownValues,
  ownersOf,
  valuesCommand,
  type Level,
} from './keyframeEdits'
import { useKeyframeWorkspace } from './keyframeWorkspaceStore'
import { CommandsGroup } from './shortcuts/CommandsGroup'
import { PresetsGroup } from './shortcuts/PresetsGroup'
import { movableSelection, steppedOffsets } from './stageDrag'
import type { KeyframeEditing } from './useKeyframeEditing'

export function ElementGroups({ editing, levels }: { editing: KeyframeEditing; levels: readonly Level[] }) {
  // Nøkkel per utvalg, så noe halvt skrevet aldri havner på et annet element.
  const key = levels.map(([element]) => element.id).join(' ')
  const props = { editing, levels }
  return (
    <>
      <CommandsGroup {...props} />
      <OpacityGroup key={`opacity ${key}`} {...props} />
      <OffsetGroup key={`offset ${key}`} {...props} />
      <PanelGroup {...props} />
      <AlignGroup {...props} />
      <WrittenGroup {...props} />
      <PresetsGroup key={`presets ${key}`} {...props} />
      {editing.keyframe && editing.index > 0 && <MotionGroup key={`motion ${key}`} {...props} keyframe={editing.keyframe} />}
    </>
  )
}

interface GroupProps {
  editing: KeyframeEditing
  levels: readonly Level[]
}

/** Elementene som bærer en egenskap, og det som gjøres med den. `null` når ikke alle nivåene har den. */
function useProperty({ editing, levels }: GroupProps, property: ElementProperty) {
  const run = useEditorStore((state) => state.run)
  const owners = ownersOf(levels, property)
  if (!owners) return null
  const command = (changes: Changes<ElementValues>) => valuesCommand(editing.target, forEach(owners, changes))
  return { owners, run, command, set: (label: string, changes: Changes<ElementValues>): void => void run(label, command(changes)) }
}

/** En gruppe for én egenskap, med tilbakestilling og «Bruk på flere nøkkelbilder». */
function PropertyGroup({
  id,
  title,
  name,
  editing,
  owners,
  properties,
  ordinary,
  children,
}: {
  id: string
  title: string
  /** Egenskapen i en setning: «Bruk <name> på flere nøkkelbilder». */
  name: string
  editing: KeyframeEditing
  owners: readonly SlideElement[]
  properties: readonly ElementProperty[]
  /** Verdien er den sliden har ellers, for alle som er valgt. */
  ordinary: boolean
  children: ReactNode
}) {
  const run = useEditorStore((state) => state.run)
  const { target, pose, keyframes, index } = editing
  const spread = (scope: KeyframeScope): void => {
    run(`Bruk ${name} i flere nøkkelbilder`, valuesCommand(target, currentValues(owners, pose, properties), scope))
  }
  return (
    <ThemeGroup
      id={`keyframe-${id}`}
      title={title}
      resetLabel={`Tilbakestill ${name}`}
      resetDisabled={ordinary}
      onReset={() => run(`Tilbakestill ${name}`, valuesCommand(target, forEach(owners, Object.fromEntries(properties.map((property) => [property, null])))))}
      actions={
        <MenuButton
          id={`keyframe-scope-${id}`}
          label={`Bruk ${name} på flere nøkkelbilder`}
          title={`Bruk ${name} også på`}
          tooltip="Bruk på flere nøkkelbilder"
          icon="more"
          className="btn--ghost btn--icon menu-button--icon"
          disabled={keyframes.length < 2}
          entries={() => [
            {
              kind: 'action',
              id: 'following',
              label: 'Alle etterfølgende nøkkelbilder',
              disabled: index >= keyframes.length - 1,
              onSelect: () => spread('following'),
            },
            { kind: 'action', id: 'all', label: 'Alle nøkkelbildene på sliden', onSelect: () => spread('all') },
          ]}
        />
      }
    >
      {children}
    </ThemeGroup>
  )
}

const percent = (value: number): number => Math.round(value * 100)

function OpacityGroup(props: GroupProps) {
  const property = useProperty(props, 'opacity')
  if (!property) return null
  const { owners, set, command } = property
  const { editing } = props
  const opacity = common(ownValues(owners, editing.pose, 'opacity').map(percent))
  return (
    <PropertyGroup id="opacity" title="Synlighet" name="synlighet" editing={editing} owners={owners} properties={['opacity']} ordinary={opacity === 100}>
      <div className="kf-line">
        <DraftSlider
          label="Opasitet"
          value={opacity}
          rest={100}
          min={0}
          max={100}
          step={percent(KEYFRAME_OPACITY_STEP)}
          text={(value) => `${value} %`}
          historyLabel="Opasitet"
          target={`opacity:${editing.target.keyframeId}:${owners.map(({ id }) => id).join()}`}
          command={(value) => command({ opacity: value / 100 })}
          testId="keyframe-opacity"
        />
        <output className="kf-value" data-testid="keyframe-opacity-value">
          {opacity === undefined ? 'Ulike' : `${opacity} %`}
        </output>
      </div>
      <Segmented
        label="Synlighet"
        value={opacity === 0 ? 'hidden' : opacity === 100 ? 'shown' : undefined}
        testId="keyframe-visibility"
        options={[
          { value: 'shown', label: 'Vis' },
          { value: 'hidden', label: 'Skjul' },
        ]}
        onChange={(value) => set(value === 'hidden' ? 'Skjul' : 'Vis', { opacity: value === 'hidden' ? 0 : 1 })}
      />
    </PropertyGroup>
  )
}

const EDGES: readonly { axis: 'x' | 'y'; edge: HorizontalEdge | VerticalEdge; label: string; name: string; arrow: string }[] = [
  { axis: 'y', edge: 'top', label: 'Rett over sliden', name: 'Utenfor oppe', arrow: '↑' },
  { axis: 'x', edge: 'left', label: 'Rett til venstre for sliden', name: 'Utenfor til venstre', arrow: '←' },
  { axis: 'x', edge: 'right', label: 'Rett til høyre for sliden', name: 'Utenfor til høyre', arrow: '→' },
  { axis: 'y', edge: 'bottom', label: 'Rett under sliden', name: 'Utenfor nede', arrow: '↓' },
]

function OffsetGroup(props: GroupProps) {
  const property = useProperty(props, 'x')
  const measured = useKeyframeWorkspace((state) => state.measured)
  if (!property) return null
  const { owners, set, run } = property
  const { editing } = props
  const step = (axis: 'x' | 'y', delta: number): void => {
    const ids = movableSelection(editing.elements, owners.map(({ id }) => id))
    const values = steppedOffsets({ ...editing, measured }, ids, axis, delta)
    if (Object.keys(values).length > 0) run('Forskyvning', valuesCommand(editing.target, values))
  }
  const at = { x: common(ownValues(owners, editing.pose, 'x')), y: common(ownValues(owners, editing.pose, 'y')) }
  const edge = EDGES.find(({ axis, edge: side }) => at[axis] === side)
  const number = (axis: 'x' | 'y') => {
    const value = at[axis]
    return (
      <NumberField
        label={axis.toUpperCase()}
        value={typeof value === 'number' ? value : null}
        placeholder={value === undefined ? 'ulik' : 'kant'}
        onStep={(delta) => step(axis, delta)}
        unit="px"
        testId={`keyframe-${axis}`}
        onCommit={(next) => set('Forskyvning', { [axis]: Math.round(next) })}
      />
    )
  }
  /** Rett utenfor én kant. Et element som var utenfor på den andre aksen, kommer tilbake på den. */
  const toEdge = (axis: 'x' | 'y', side: HorizontalEdge | VerticalEdge): void => {
    const other = axis === 'x' ? 'y' : 'x'
    const values = Object.fromEntries(
      owners.map(({ id }) => [id, { [axis]: side, ...(typeof editing.pose.get(id)?.[other] === 'string' ? { [other]: null } : {}) }]),
    )
    run('Utenfor sliden', valuesCommand(editing.target, values))
  }
  return (
    <PropertyGroup id="offset" title="Forskyvning" name="forskyvning" editing={editing} owners={owners} properties={['x', 'y']} ordinary={at.x === 0 && at.y === 0}>
      <div className="kf-offset">
        <div className="kf-offset__numbers">
          {number('x')}
          {number('y')}
        </div>
        <div className="kf-edges" role="group" aria-label="Plasser utenfor sliden">
          {EDGES.map(({ axis, edge: side, label, arrow }) => (
            <button
              key={side}
              type="button"
              className="kf-edge"
              data-edge={side}
              data-testid={`keyframe-edge-${side}`}
              aria-pressed={at[axis] === side}
              aria-label={label}
              title={label}
              onClick={() => toEdge(axis, side)}
            >
              {arrow}
            </button>
          ))}
          <span className="kf-edges__slide" aria-hidden="true" />
        </div>
      </div>
      <Note>{edge ? edge.name : 'Dra på sliden. Shift låser retningen.'}</Note>
    </PropertyGroup>
  )
}

function PanelGroup(props: GroupProps) {
  const property = useProperty(props, 'panel')
  if (!property) return null
  const { owners, set } = property
  const panel = common(ownValues(owners, props.editing.pose, 'panel'))
  return (
    <PropertyGroup id="panel" title="Tittelpanel" name="tittelpanelet" editing={props.editing} owners={owners} properties={['panel']} ordinary={panel === 'up'}>
      <Segmented
        label="Tittelpanel"
        value={panel}
        testId="keyframe-panel"
        options={[
          { value: 'up', label: 'Oppe' },
          { value: 'down', label: 'Trukket ned' },
        ]}
        onChange={(value) => set('Tittelpanel', { panel: value })}
      />
    </PropertyGroup>
  )
}

function AlignGroup(props: GroupProps) {
  const property = useProperty(props, 'align')
  if (!property) return null
  const { owners, set } = property
  const { pose } = props.editing
  const own = common(ownValues(owners, pose, 'align'))
  return (
    <PropertyGroup id="align" title="Justering" name="justering" editing={props.editing} owners={owners} properties={['align']} ordinary={own === null}>
      <Segmented
        label="Justering"
        value={common(owners.map(({ id, ordinaryAlign }) => pose.get(id)?.align ?? ordinaryAlign)) ?? undefined}
        testId="keyframe-align"
        options={[
          { value: 'left', label: 'Venstre', icon: 'align-left' },
          { value: 'center', label: 'Midten', icon: 'align-center' },
          { value: 'right', label: 'Høyre', icon: 'align-right' },
        ]}
        onChange={(value) => set('Justering', { align: value })}
      />
      <Note>{own === undefined ? MIXED : own === null ? 'Som ellers på sliden' : 'Bare i dette nøkkelbildet'}</Note>
    </PropertyGroup>
  )
}

function WrittenGroup(props: GroupProps) {
  const property = useProperty(props, 'written')
  if (!property) return null
  const { owners, set } = property
  const written = common(ownValues(owners, props.editing.pose, 'written'))
  return (
    <PropertyGroup id="written" title="Tekst" name="skrevet tekst" editing={props.editing} owners={owners} properties={['written']} ordinary={written === true}>
      <Segmented
        label="Tekst"
        value={written === undefined ? undefined : written ? 'written' : 'unwritten'}
        testId="keyframe-written"
        options={[
          { value: 'written', label: 'Skrevet' },
          { value: 'unwritten', label: 'Uskrevet' },
        ]}
        onChange={(value) => set('Skrevet tekst', { written: value === 'written' })}
      />
      <Note>Fra uskrevet til skrevet vises teksten bokstav for bokstav.</Note>
    </PropertyGroup>
  )
}

/** Egen varighet, eget forløp og egen forsinkelse. Det vanlige er at elementet følger nøkkelbildet. */
function MotionGroup({ editing, levels, keyframe }: GroupProps & { keyframe: Keyframe }) {
  const run = useEditorStore((state) => state.run)
  const [later, setLater] = useState(false)
  const motions = levels.map((level) => levelMotion(level, keyframe))
  const ids = motionElements(levels)
  const own = motions.some((motion) => motion.own)
  const delay = common(motions.map(({ delayMs }) => delayMs))
  const command = (motion: Changes<ElementMotion> | null) => motionCommand(editing.target, ids, motion)
  return (
    <ThemeGroup
      id="keyframe-motion"
      title="Bevegelsen hit"
      actions={
        <span
          className={own ? 'kf-own' : 'kf-same'}
          title={own ? undefined : 'Endre her for å gi det som er valgt sin egen bevegelse'}
          data-testid="keyframe-motion-state"
        >
          {own ? 'Egen' : 'Som nøkkelbildet'}
        </span>
      }
      resetLabel="Følg nøkkelbildet igjen"
      onReset={own ? () => run('Følg nøkkelbildet igjen', command(null)) : undefined}
    >
      <DurationControl
        value={common(motions.map(({ durationMs }) => durationMs))}
        max={KEYFRAME_MAX_MS}
        historyLabel="Egen varighet"
        target={`motion:${keyframe.id}:${ids.join()}`}
        command={(durationMs) => command({ durationMs })}
      />
      <EasingPicker value={common(motions.map(({ easing }) => easing))} onChange={(easing) => run('Eget forløp', command({ easing }))} />
      {later || delay !== 0 ? (
        <SecondsField
          label="Begynn senere"
          value={delay}
          max={KEYFRAME_MAX_DELAY_MS}
          testId="keyframe-delay"
          onCommit={(delayMs) => run('Egen forsinkelse', command({ delayMs: delayMs > 0 ? delayMs : null }))}
        />
      ) : (
        <button type="button" className="kf-link" data-testid="keyframe-later" onClick={() => setLater(true)}>
          Begynn litt senere enn resten …
        </button>
      )}
    </ThemeGroup>
  )
}
