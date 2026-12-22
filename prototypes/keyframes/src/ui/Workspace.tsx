/** Bunnflaten «Nøkkelbilder»: alt som stilles på det som er valgt, eller på overgangen når ingenting er det. */

import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Icon } from '../../../../src/ui/components/Icon'
import { elementsOf, pathTo, revealOrder, type ElementTree } from '../model/elements'
import { isHighlighted, stateOf } from '../model/keyframes'
import { MAX_DURATION, MAX_WAIT, type Align, type Edge, type ElementDef, type ElementState, type ElementTiming, type Keyframe, type Property } from '../model/types'
import { framesOf, slideOf, usePrototype, type QuickCommand } from '../store'
import { EasingPicker, Group, NumberInput, Segmented, Slider, SpreadMenu } from './controls'
import { keyframeName, seconds } from './labels'
import { PresetGroup } from './PresetGroup'
import { PREVIEW_ACTIONS } from './previewActions'

const HEIGHT = { min: 170, max: 460 }

export function Workspace() {
  const open = usePrototype((state) => state.open)
  const height = usePrototype((state) => state.height)
  const set = usePrototype((state) => state.set)
  const from = useRef<{ y: number; height: number } | null>(null)
  const resize = (next: number) => set({ height: Math.min(HEIGHT.max, Math.max(HEIGHT.min, next)) })

  return (
    <section className="theme-workspace kf-workspace" data-shell="desktop" data-collapsed={open ? undefined : ''} style={{ height: open ? height : 43 }} aria-label="Nøkkelbilder">
      {open && (
        <div
          className="theme-workspace__resize"
          role="separator"
          aria-label="Høyden på arbeidsflaten"
          aria-orientation="horizontal"
          aria-valuenow={height}
          aria-valuemin={HEIGHT.min}
          aria-valuemax={HEIGHT.max}
          tabIndex={0}
          onPointerDown={(event: PointerEvent) => {
            event.currentTarget.setPointerCapture(event.pointerId)
            from.current = { y: event.clientY, height }
          }}
          onPointerMove={(event: PointerEvent) => from.current && resize(from.current.height + from.current.y - event.clientY)}
          onPointerUp={() => {
            from.current = null
          }}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
            event.preventDefault()
            event.stopPropagation()
            resize(height + (event.key === 'ArrowUp' ? 16 : -16))
          }}
        />
      )}
      <WorkspaceHead />
      {open && (
        <div className="theme-workspace__body kf-body">
          <WorkspaceBody />
        </div>
      )}
    </section>
  )
}

function WorkspaceHead() {
  const open = usePrototype((state) => state.open)
  const audience = usePrototype((state) => state.audience)
  const index = usePrototype((state) => state.index)
  const count = usePrototype((state) => framesOf(state).length)
  const set = usePrototype((state) => state.set)
  const startPreview = usePrototype((state) => state.startPreview)
  return (
    <header className="theme-workspace__head">
      <div className="bottom-switch" role="group" aria-label="Arbeidsflate">
        <button type="button" className="bottom-switch__option" aria-pressed={false} disabled title="Temaet er ikke med i prototypen">
          <Icon name="palette" size={14} />
          <span>Tema</span>
        </button>
        <button type="button" className="bottom-switch__option" aria-pressed={open} data-testid="workspace-switch" onClick={() => set({ open: true })}>
          <Icon name="steps" size={14} />
          <span>Nøkkelbilder</span>
        </button>
      </div>
      <div className="theme-workspace__tools">
        <button
          type="button"
          className={audience ? 'btn btn--sm btn--active' : 'btn btn--sm btn--ghost'}
          aria-pressed={audience}
          title="Skjul alle markeringer og vis nøyaktig det publikum ser"
          data-testid="audience"
          onClick={() => set({ audience: !audience, open: true })}
        >
          <Icon name="eye" size={14} /> Som publikum
        </button>
        <span className="kf-divider" />
        {PREVIEW_ACTIONS.map((action) => (
          <button
            key={action.id}
            type="button"
            className={action.id === 'transition' ? 'btn btn--sm btn--primary' : 'btn btn--sm'}
            title={action.title}
            disabled={count === 0 || !action.enabled(index, count)}
            data-testid={`preview-${action.id}`}
            onClick={() => startPreview(action.mode, action.from(index))}
          >
            {action.id === 'transition' && <Icon name="play" size={13} />} {action.label}
          </button>
        ))}
        <span className="kf-divider" />
        <button
          type="button"
          className="btn btn--ghost btn--icon btn--sm"
          aria-label={open ? 'Fold sammen' : 'Fold ut'}
          title={open ? 'Fold sammen og gå tilbake til sliden' : 'Fold ut'}
          data-testid="workspace-toggle"
          onClick={() => set({ open: !open, audience: false })}
        >
          <Icon name={open ? 'chevron-down' : 'chevron-up'} size={15} />
        </button>
      </div>
    </header>
  )
}

function WorkspaceBody() {
  const slide = usePrototype(slideOf)
  const frames = usePrototype(framesOf)
  const index = usePrototype((state) => state.index)
  const selection = usePrototype((state) => state.selection)
  const tree = elementsOf(slide)
  const elements = selection.map((id) => tree.get(id)).filter((element) => element !== undefined)
  const keyframe = frames[index]
  if (frames.length === 0 && elements.length === 0) return <EmptyState tree={tree} />
  return (
    <>
      <PathRow tree={tree} elements={elements} index={index} count={frames.length} />
      <div className="theme-workspace__groups kf-groups">
        {elements.length > 0 ? (
          <ElementGroups tree={tree} elements={elements} keyframe={keyframe} />
        ) : (
          keyframe && <TransitionGroups keyframe={keyframe} index={index} />
        )}
      </div>
    </>
  )
}

function EmptyState({ tree }: { tree: ElementTree }) {
  const revealAll = usePrototype((state) => state.revealAll)
  const start = usePrototype((state) => state.start)
  const order = revealOrder(tree)
  return (
    <div className="kf-empty" data-testid="kf-empty">
      <div>
        <h2>Sliden har ingen nøkkelbilder ennå</h2>
        <p>Den vises med alt innhold med en gang. Et nøkkelbilde bestemmer hvordan sliden ser ut på et bestemt tidspunkt.</p>
      </div>
      <div className="kf-empty__choices">
        <button type="button" className="btn btn--primary" disabled={order.length === 0} data-testid="reveal-all" onClick={() => revealAll(order)}>
          <Icon name="steps" size={15} /> Avdekk innholdet, ett og ett
        </button>
        <button type="button" className="btn" data-testid="start-keyframes" onClick={start}>
          Begynn med sliden slik den er
        </button>
        <span className="hint">Eller klikk på noe på sliden og velg hva som skal skje med det.</span>
      </div>
    </div>
  )
}

/** Hvor man er: nøkkelbildet, og stien ned til det valgte. Hvert nivå kan trykkes. */
function PathRow({ tree, elements, index, count }: { tree: ElementTree; elements: readonly ElementDef[]; index: number; count: number }) {
  const select = usePrototype((state) => state.select)
  const set = usePrototype((state) => state.set)
  const point = (id: string | null) => () => set({ pointed: id })
  const single = elements.length === 1 ? elements[0] : null
  const path = single ? pathTo(tree, single.id) : []
  const level = (element: ElementDef, className: string) => (
    <button
      type="button"
      className={className}
      aria-current={element.id === single?.id ? 'true' : undefined}
      onPointerEnter={point(element.id)}
      onPointerLeave={point(null)}
      onClick={() => {
        select([element.id])
        set({ pointed: null })
      }}
    >
      {element.label}
    </button>
  )
  return (
    <nav className="kf-path" aria-label="Det som er valgt" data-testid="kf-path">
      <button type="button" className="kf-path__frame" aria-current={elements.length === 0 ? 'true' : undefined} title="Vis overgangen inn til nøkkelbildet" onClick={() => select([])}>
        <Icon name="steps" size={13} /> {count === 0 ? 'Nytt nøkkelbilde' : `${keyframeName(index)} av ${count}`}
      </button>
      {path.map((element) => (
        <span key={element.id} className="kf-path__step">
          <Icon name="chevron-right" size={12} />
          {level(element, 'kf-path__level')}
        </span>
      ))}
      {single && single.children.length > 0 && (
        <span className="kf-path__step kf-path__inner">
          <Icon name="chevron-right" size={12} />
          {single.children.map((id) => {
            const child = tree.get(id)
            return child ? <span key={id}>{level(child, 'kf-path__child')}</span> : null
          })}
        </span>
      )}
      {elements.length > 1 && (
        <span className="kf-path__step">
          <Icon name="chevron-right" size={12} />
          <span className="kf-path__many">{elements.length} valgt</span>
          <button type="button" className="kf-path__child" onClick={() => select([])}>
            Opphev valget
          </button>
        </span>
      )}
    </nav>
  )
}

/* ------------------------------------------------------------------ *
 * Overgangen
 * ------------------------------------------------------------------ */

const DURATIONS = [0, 300, 600, 1000, 2000]
/** Glidebryteren går til to sekunder; lengre tider skrives i feltet. */
const SLIDER_MAX = 2000
const inRange = (value: number, max: number): number => Math.round(Math.min(max, Math.max(0, value)))

function DurationControl({ value, choices = true, onChange, onDone }: { value: number | null; choices?: boolean; onChange: (value: number, gesture: boolean) => void; onDone: () => void }) {
  return (
    <div className="kf-control">
      <div className="kf-line">
        <span className="kf-line__label">Varighet</span>
        <Slider
          label="Varighet"
          value={Math.min(SLIDER_MAX, value ?? 0)}
          min={0}
          max={SLIDER_MAX}
          step={100}
          mixed={value === null}
          valueText={value === null ? 'forskjellige' : seconds(value)}
          onChange={(next) => onChange(next, true)}
          onDone={onDone}
        />
        <NumberInput
          label="Varighet i sekunder"
          hideLabel
          value={value === null ? null : value / 1000}
          unit="s"
          step={0.1}
          decimals={2}
          width={52}
          placeholder="ulik"
          testId="duration"
          onCommit={(next) => onChange(inRange(next * 1000, MAX_DURATION), false)}
        />
      </div>
      {choices && (
        <div className="kf-quick">
          {DURATIONS.map((duration) => (
            <button key={duration} type="button" className="kf-chip" aria-pressed={duration === value} onClick={() => onChange(duration, false)}>
              {duration === 0 ? 'Med en gang' : seconds(duration)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function TransitionGroups({ keyframe, index }: { keyframe: Keyframe; index: number }) {
  const setTransition = usePrototype((state) => state.setTransition)
  const endGesture = usePrototype((state) => state.endGesture)
  const change = (patch: Partial<Omit<Keyframe, 'id' | 'states'>>, gesture?: string) => setTransition(index, patch, gesture)
  if (index === 0) {
    return (
      <Group id="first" title="Det første nøkkelbildet">
        <p className="hint kf-text">
          Slik står sliden når den kommer inn. Klikk på noe på sliden for å endre det, eller legg til et nøkkelbilde i filmstripen for å bestemme hva som skjer videre.
        </p>
      </Group>
    )
  }
  return (
    <>
      <Group id="start" title="Overgangen starter">
        <Segmented
          label="Start"
          value={keyframe.start}
          testId="start"
          options={[
            { value: 'click', label: 'Ved klikk' },
            { value: 'auto', label: 'Automatisk' },
          ]}
          onChange={(start) => change({ start })}
        />
        {keyframe.start === 'auto' ? (
          <NumberInput
            label="Vent etter forrige"
            value={keyframe.wait / 1000}
            unit="s"
            step={0.1}
            decimals={2}
            width={52}
            testId="wait"
            onCommit={(wait) => change({ wait: inRange(wait * 1000, MAX_WAIT) })}
          />
        ) : (
          <p className="hint kf-text kf-text--narrow">Venter til du går videre.</p>
        )}
      </Group>
      <Group id="motion" title="Bevegelse">
        <DurationControl value={keyframe.duration} onChange={(duration, gesture) => change({ duration }, gesture ? `duration-${index}` : undefined)} onDone={endGesture} />
        <EasingPicker value={keyframe.easing} onChange={(easing) => change({ easing })} />
      </Group>
      <Group id="tip" title="Det som endrer seg" muted>
        <p className="hint kf-text">Klikk på noe på sliden for å bestemme hvordan det skal se ut i dette nøkkelbildet. Slaids beveger det dit fra nøkkelbildet før.</p>
      </Group>
    </>
  )
}

/* ------------------------------------------------------------------ *
 * Det valgte
 * ------------------------------------------------------------------ */

/** Verdien når den er lik for alle, ellers `undefined`. */
function common<T>(values: readonly T[]): T | undefined {
  return values.every((value) => value === values[0]) ? values[0] : undefined
}

function ElementGroups({ tree, elements, keyframe }: { tree: ElementTree; elements: readonly ElementDef[]; keyframe: Keyframe | undefined }) {
  const setValues = usePrototype((state) => state.setValues)
  const spread = usePrototype((state) => state.spread)
  const endGesture = usePrototype((state) => state.endGesture)
  const several = usePrototype((state) => framesOf(state).length > 1)
  const states = elements.map((element) => stateOf(keyframe, element.id))
  const has = (property: Property) => elements.every((element) => element.properties.includes(property))
  const apply = (property: Property, change: (state: ElementState) => ElementState, gesture?: string) =>
    setValues(property, new Map(elements.map((element, i) => [element.id, change(states[i])])), gesture)
  const tools = (property: Property, name: string, ordinary: boolean): ReactNode => (
    <SpreadMenu id={property} property={name} disabled={ordinary} onReset={() => apply(property, () => ({}))} onSpread={(scope) => several && spread(property, scope)} />
  )

  const opacity = common(states.map((state) => state.opacity ?? 100))
  const text = common(states.map((state) => state.text ?? 'written'))
  const panel = common(states.map((state) => state.panel ?? 'up'))
  const align = common(states.map((state) => state.align ?? null))

  return (
    <>
      <QuickCommands tree={tree} keyframe={keyframe} />
      <Group id="opacity" title="Synlighet" actions={tools('opacity', 'synlighet', opacity === 100)}>
        <div className="kf-line">
          <Slider
            label="Opasitet"
            value={opacity ?? 100}
            min={0}
            max={100}
            step={10}
            mixed={opacity === undefined}
            valueText={opacity === undefined ? 'forskjellige' : `${opacity} %`}
            onChange={(value) => apply('opacity', () => ({ opacity: value }), 'opacity')}
            onDone={endGesture}
            testId="opacity"
          />
          <output className="kf-value" data-testid="opacity-value">
            {opacity === undefined ? 'Ulike' : `${opacity} %`}
          </output>
        </div>
        <Segmented
          label="Synlighet"
          value={opacity === 0 ? 'hidden' : opacity === 100 ? 'shown' : null}
          testId="visibility"
          options={[
            { value: 'shown', label: 'Vis' },
            { value: 'hidden', label: 'Skjul' },
          ]}
          onChange={(value) => apply('opacity', () => ({ opacity: value === 'hidden' ? 0 : 100 }))}
        />
      </Group>
      {has('offset') && <OffsetGroup states={states} apply={apply} tools={tools} />}
      {has('panel') && (
        <Group id="panel" title="Tittelpanel" actions={tools('panel', 'oppe eller nede', panel === 'up')}>
          <Segmented
            label="Tittelpanel"
            value={panel ?? null}
            testId="panel"
            options={[
              { value: 'up', label: 'Oppe' },
              { value: 'down', label: 'Trukket ned' },
            ]}
            onChange={(value) => apply('panel', () => (value === 'down' ? { panel: 'down' } : {}))}
          />
        </Group>
      )}
      {has('align') && (
        <Group id="align" title="Justering" actions={tools('align', 'justering', align === null)}>
          <Segmented<Align>
            label="Justering"
            value={align ?? null}
            testId="align"
            options={[
              { value: 'left', label: 'Venstre', icon: 'align-left' },
              { value: 'center', label: 'Midten', icon: 'align-center' },
              { value: 'right', label: 'Høyre', icon: 'align-right' },
            ]}
            onChange={(value) => apply('align', () => ({ align: value }))}
          />
          <span className="kf-note">{align === undefined ? 'Forskjellige' : align === null ? 'Som ellers på sliden' : 'Bare i dette nøkkelbildet'}</span>
        </Group>
      )}
      {has('text') && (
        <Group id="text" title="Tekst" actions={tools('text', 'skrevet tekst', text === 'written')}>
          <Segmented
            label="Tekst"
            value={text ?? null}
            testId="text"
            options={[
              { value: 'written', label: 'Skrevet' },
              { value: 'unwritten', label: 'Uskrevet' },
            ]}
            onChange={(value) => apply('text', () => (value === 'unwritten' ? { text: 'unwritten' } : {}))}
          />
          <span className="kf-note">Fra uskrevet til skrevet vises teksten bokstav for bokstav.</span>
        </Group>
      )}
      <PresetGroup elements={elements} states={states} />
      {keyframe && <TimingGroup keyframe={keyframe} states={states} apply={apply} />}
    </>
  )
}

const COMMANDS: readonly { id: QuickCommand; label: string; title: string }[] = [
  { id: 'reveal', label: 'Avdekk', title: 'Skjul det fram til nå, og la det komme fram' },
  { id: 'hide', label: 'Skjul', title: 'La det forsvinne, her og videre' },
  { id: 'highlight', label: 'Fremhev', title: 'Ton ned alt annet innhold' },
  { id: 'clear', label: 'Opphev fremheving', title: 'Vis alt som var tonet ned, som vanlig igjen' },
]

function QuickCommands({ tree, keyframe }: { tree: ElementTree; keyframe: Keyframe | undefined }) {
  const command = usePrototype((state) => state.command)
  const inNew = usePrototype((state) => state.commandInNew)
  const set = usePrototype((state) => state.set)
  const highlighted = isHighlighted(keyframe, tree)
  return (
    <Group id="commands" title="Hurtigkommandoer">
      <div className="kf-commands">
        {COMMANDS.map(({ id, label, title }) => (
          <button key={id} type="button" className="btn btn--sm" title={title} disabled={id === 'clear' && !highlighted} data-testid={`command-${id}`} onClick={() => command(id)}>
            {label}
          </button>
        ))}
      </div>
      <Segmented
        label="Hvor kommandoen virker"
        value={inNew ? 'new' : 'here'}
        options={[
          { value: 'new', label: 'Nytt nøkkelbilde' },
          { value: 'here', label: 'Dette' },
        ]}
        onChange={(value) => set({ commandInNew: value === 'new' })}
      />
    </Group>
  )
}

type Apply = (property: Property, change: (state: ElementState) => ElementState, gesture?: string) => void

const EDGES: readonly { edge: Edge; label: string; arrow: string }[] = [
  { edge: 'top', label: 'Rett over sliden', arrow: '↑' },
  { edge: 'left', label: 'Rett til venstre for sliden', arrow: '←' },
  { edge: 'right', label: 'Rett til høyre for sliden', arrow: '→' },
  { edge: 'bottom', label: 'Rett under sliden', arrow: '↓' },
]
const EDGE_NAME: Record<Edge, string> = { left: 'Utenfor til venstre', right: 'Utenfor til høyre', top: 'Utenfor oppe', bottom: 'Utenfor nede' }

function OffsetGroup({ states, apply, tools }: { states: readonly ElementState[]; apply: Apply; tools: (property: Property, name: string, ordinary: boolean) => ReactNode }) {
  const x = common(states.map((state) => state.x ?? 0))
  const y = common(states.map((state) => state.y ?? 0))
  const edge = common(states.map((state) => state.edge ?? null))
  const horizontal = edge === 'left' || edge === 'right'
  const free = (state: ElementState, axis: 'x' | 'y') => {
    const kept = state.edge && (axis === 'x' ? state.edge === 'top' || state.edge === 'bottom' : state.edge === 'left' || state.edge === 'right')
    return kept ? state.edge : undefined
  }
  return (
    <Group id="offset" title="Forskyvning" actions={tools('offset', 'forskyvning', x === 0 && y === 0 && edge === null)}>
      <div className="kf-offset">
        <div className="kf-offset__numbers">
          <NumberInput
            label="X"
            unit="px"
            value={edge && horizontal ? null : (x ?? null)}
            placeholder={edge && horizontal ? 'kant' : 'ulik'}
            testId="offset-x"
            onCommit={(next) => apply('offset', (state) => ({ ...state, x: Math.round(next), edge: free(state, 'x') }))}
          />
          <NumberInput
            label="Y"
            unit="px"
            value={edge && !horizontal ? null : (y ?? null)}
            placeholder={edge && !horizontal ? 'kant' : 'ulik'}
            testId="offset-y"
            onCommit={(next) => apply('offset', (state) => ({ ...state, y: Math.round(next), edge: free(state, 'y') }))}
          />
        </div>
        <div className="kf-edges" role="group" aria-label="Plasser utenfor sliden">
          {EDGES.map(({ edge: side, label, arrow }) => (
            <button
              key={side}
              type="button"
              className="kf-edge"
              data-edge={side}
              aria-pressed={edge === side}
              aria-label={label}
              title={label}
              onClick={() =>
                apply('offset', (state) => {
                  const sideways = side === 'left' || side === 'right'
                  return { x: sideways ? undefined : state.x, y: sideways ? state.y : undefined, edge: side }
                })
              }
            >
              {arrow}
            </button>
          ))}
          <span className="kf-edges__slide" aria-hidden="true" />
        </div>
      </div>
      <span className="kf-note">{edge ? EDGE_NAME[edge] : 'Dra på sliden. Shift låser retningen.'}</span>
    </Group>
  )
}

/** Egen varighet og eget forløp. Det vanlige er at elementet følger nøkkelbildet. */
function TimingGroup({ keyframe, states, apply }: { keyframe: Keyframe; states: readonly ElementState[]; apply: Apply }) {
  const endGesture = usePrototype((state) => state.endGesture)
  const index = usePrototype((state) => state.index)
  const [more, setMore] = useState(false)
  if (index === 0) return null
  const own = states.some((state) => state.timing)
  const duration = common(states.map((state) => state.timing?.duration ?? keyframe.duration))
  const easing = common(states.map((state) => state.timing?.easing ?? keyframe.easing))
  const delay = common(states.map((state) => state.timing?.delay ?? 0))
  const change = (patch: ElementTiming, gesture?: string) => apply('timing', (state) => ({ timing: { ...state.timing, ...patch } }), gesture)
  return (
    <Group
      id="timing"
      title="Bevegelsen hit"
      actions={
        <>
          <span className={own ? 'kf-own' : 'kf-same'} title={own ? undefined : 'Endre her for å gi det som er valgt sin egen bevegelse'} data-testid="timing-state">
            {own ? 'Egen' : 'Som nøkkelbildet'}
          </span>
          {own && (
            <button type="button" className="btn btn--ghost btn--icon btn--sm theme-group__reset" title="Følg nøkkelbildet igjen" aria-label="Følg nøkkelbildet igjen" data-testid="follow-keyframe" onClick={() => apply('timing', () => ({}))}>
              <Icon name="reset" size={13} />
            </button>
          )}
        </>
      }
    >
      <DurationControl choices={false} value={duration ?? null} onChange={(value, gesture) => change({ duration: value }, gesture ? 'timing' : undefined)} onDone={endGesture} />
      <EasingPicker value={easing ?? null} onChange={(value) => change({ easing: value })} />
      {more || (delay ?? 1) > 0 ? (
        <NumberInput
          label="Begynn senere"
          value={delay === undefined ? null : delay / 1000}
          unit="s"
          step={0.1}
          decimals={2}
          width={52}
          placeholder="ulik"
          testId="delay"
          onCommit={(value) => change({ delay: inRange(value * 1000, MAX_DURATION) || undefined })}
        />
      ) : (
        <button type="button" className="kf-link" onClick={() => setMore(true)}>
          Begynn litt senere enn resten …
        </button>
      )}
    </Group>
  )
}

