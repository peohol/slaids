/**
 * Gradienteditoren (IMPLEMENTATION_PLAN.md § 14.1, etappe 2): én felles
 * editor for hvert fyll- og bakgrunnsfelt som kan ha en gradient.
 *
 * Den er kontrollert: eieren gir gradienten (`value`) og får hver ferdige
 * endring tilbake (`onChange`) – ett kall per drag, per tastetrykk, per felt og
 * per knapp, så eieren kan gjøre hvert kall til ett angresteg. Mens et drag
 * pågår, får eieren utkastet gjennom `onPreview` (og `null` når det er over),
 * så det som fylles, kan vises live uten å lagres.
 *
 * Hva hver handling gjør med gradienten, står i `gradientEdit.ts`. Her er
 * bare hvordan den tas: stripen med håndtakene, forhåndsvisningen i objektets
 * proporsjoner, og feltene for det som er enklere å skrive enn å dra.
 * Enkeltfargene velges med paletten og systemets fargevelger, som overalt
 * ellers.
 */

import { useState } from 'react'
import * as Popover from '@radix-ui/react-popover'
import {
  DEFAULT_GRADIENT_CENTER,
  MAX_GRADIENT_STOPS,
  MIN_GRADIENT_STOPS,
  distributeGradientStops,
  reverseGradient,
  transitionWidth,
  type Gradient,
  type GradientType,
} from '../../../domain/gradient'
import {
  addStop,
  moveStopEdge,
  moveStopOrder,
  removeStop,
  roomiestPosition,
  setAngle,
  setAspectRatio,
  setCenter,
  setGradientType,
  setMidpoint,
  setStopColor,
  setStopInterval,
  type RememberedShape,
} from '../../../domain/gradientEdit'
import { sameFill } from '../../../domain/fill'
import { ColorSwatchGrid } from '../ColorPicker'
import { Icon } from '../Icon'
import { formatRatio } from './format'
import { AngleDial, GradientPreview } from './GradientPreview'
import { GradientStripe, type GradientSelection } from './GradientStripe'
import { NumberField } from './NumberField'
import { useGradientDrag } from './useGradientDrag'

export interface GradientEditorProps {
  value: Gradient
  /** Én ferdig endring. */
  onChange: (gradient: Gradient) => void
  /** Utkastet under et drag, og `null` når draget er over. */
  onPreview?: (gradient: Gradient | null) => void
  /** Bredde/høyde for det som fylles; forhåndsvisningen har de proporsjonene. */
  objectAspect?: number
  /** Hva som fylles, for skjermlesere: «Bakgrunnen», «Tittelpanelet» … */
  objectLabel?: string
}

type AspectChoice = 'object' | 'square' | 'custom'

const TYPE_LABELS: Record<GradientType, string> = { linear: 'Lineær', radial: 'Radiær' }

/**
 * Hva proporsjonene vises som. «Egne» som tilfeldigvis er 1, er fortsatt
 * «Egne» når det er det som ble valgt – ellers kunne et kvadratisk objekt
 * aldri få egne tall, for de begynner på objektets proporsjoner.
 */
function aspectChoice(aspectRatio: number | null, customChosen: boolean): AspectChoice {
  if (aspectRatio === null) return 'object'
  return aspectRatio === 1 && !customChosen ? 'square' : 'custom'
}

export function GradientEditor({
  value,
  onChange,
  onPreview,
  objectAspect = 16 / 9,
  objectLabel = 'Fyllet',
}: GradientEditorProps) {
  const { shown, begin } = useGradientDrag(value, onChange, onPreview)
  const [selection, setSelection] = useState<GradientSelection>({ kind: 'stop', index: 0 })
  // Vinkelen og sentrum fra sist gradienten var den andre typen, så et bytt fram og tilbake mister ingenting.
  const [remembered, setRemembered] = useState<RememberedShape>({})
  const [customAspect, setCustomAspect] = useState(false)
  const { stops, midpoints } = shown
  const count = stops.length

  // Et valg som ikke finnes lenger (en farge er fjernet), blir den nærmeste som gjør det.
  const selected: GradientSelection =
    selection.kind === 'stop'
      ? { kind: 'stop', index: Math.min(selection.index, count - 1) }
      : selection.index < count - 1
        ? selection
        : { kind: 'stop', index: count - 1 }

  // En handling som ikke endrer noe (en grense som er nådd, samme farge, en
  // gradient som alt er jevnt fordelt), er ikke et angresteg.
  const commit = (next: Gradient) => {
    if (!sameFill(next, value)) onChange(next)
  }

  const add = (position: number) => {
    const added = addStop(value, position)
    if (added.index < 0) return
    commit(added.gradient)
    setSelection({ kind: 'stop', index: added.index })
  }

  const remove = (index: number) => {
    commit(removeStop(value, index))
    setSelection({ kind: 'stop', index: Math.max(0, index - 1) })
  }

  const switchType = (type: GradientType) => {
    if (type === value.type) return
    setRemembered((before) =>
      value.type === 'linear' ? { ...before, angle: value.angle } : { ...before, center: value.center },
    )
    commit(setGradientType(value, type, remembered))
  }

  const choice = aspectChoice(shown.aspectRatio, customAspect)
  const customRatio = shown.aspectRatio ?? objectAspect

  return (
    <div className="gradient-editor" data-testid="gradient-editor">
      <GradientPreview
        gradient={shown}
        aspect={objectAspect}
        label={`${objectLabel} med gradienten`}
        onDrag={begin}
        onCommit={commit}
      />

      <GradientStripe
        gradient={shown}
        selection={selected}
        onSelect={setSelection}
        onDrag={begin}
        onCommit={commit}
        onAdd={add}
        onRemove={remove}
      />

      <div className="gradient-editor__actions">
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => add(roomiestPosition(value))}
          disabled={count >= MAX_GRADIENT_STOPS}
          data-testid="gradient-add"
        >
          <Icon name="plus" size={14} /> Legg til farge
        </button>
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => commit(distributeGradientStops(value))}
          data-testid="gradient-distribute"
        >
          Fordel jevnt
        </button>
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => {
            commit(reverseGradient(value))
            // Det valgte følger med til sin nye plass.
            setSelection(
              selected.kind === 'stop'
                ? { kind: 'stop', index: count - 1 - selected.index }
                : { kind: 'transition', index: count - 2 - selected.index },
            )
          }}
          data-testid="gradient-reverse"
        >
          Reverser
        </button>
      </div>

      {selected.kind === 'stop' ? (
        <StopPanel
          gradient={shown}
          index={selected.index}
          onCommit={commit}
          onRemove={() => remove(selected.index)}
          onMove={(to) => {
            commit(moveStopOrder(value, selected.index, to))
            setSelection({ kind: 'stop', index: to })
          }}
        />
      ) : (
        <fieldset className="gradient-editor__panel" data-testid="gradient-transition-panel">
          <legend>{`Overgang ${selected.index + 1} av ${count - 1}`}</legend>
          <div className="gradient-editor__fields">
            <NumberField
              label="Fra"
              unit="%"
              value={stops[selected.index].end}
              onCommit={(position) => commit(moveStopEdge(value, selected.index, 'end', position))}
              testId="gradient-transition-from"
            />
            <NumberField
              label="Til"
              unit="%"
              value={stops[selected.index + 1].start}
              onCommit={(position) => commit(moveStopEdge(value, selected.index + 1, 'start', position))}
              testId="gradient-transition-to"
            />
            <NumberField
              label="Midtpunkt"
              unit="%"
              value={midpoints[selected.index]}
              disabled={transitionWidth(shown, selected.index) === 0}
              onCommit={(midpoint) => commit(setMidpoint(value, selected.index, midpoint))}
              testId="gradient-transition-midpoint"
            />
          </div>
        </fieldset>
      )}

      <fieldset className="gradient-editor__panel">
        <legend>Form</legend>
        <div className="segmented" role="group" aria-label="Type">
          {(['linear', 'radial'] as const).map((type) => (
            <button
              key={type}
              type="button"
              className="btn btn--sm"
              aria-pressed={shown.type === type}
              onClick={() => switchType(type)}
              data-testid={`gradient-type-${type}`}
            >
              {TYPE_LABELS[type]}
            </button>
          ))}
        </div>
        {shown.type === 'linear' ? (
          <div className="gradient-editor__fields gradient-editor__fields--angle">
            <NumberField
              label="Vinkel"
              unit="°"
              value={shown.angle}
              onCommit={(angle) => commit(setAngle(value, angle))}
              testId="gradient-angle"
            />
            <AngleDial angle={shown.angle} gradient={value} onDrag={begin} onCommit={commit} />
          </div>
        ) : (
          <div className="gradient-editor__fields">
            <NumberField
              label="Sentrum, vannrett"
              unit="%"
              value={shown.center.x}
              onCommit={(x) => value.type === 'radial' && commit(setCenter(value, { x, y: value.center.y }))}
              testId="gradient-center-x"
            />
            <NumberField
              label="Sentrum, loddrett"
              unit="%"
              value={shown.center.y}
              onCommit={(y) => value.type === 'radial' && commit(setCenter(value, { x: value.center.x, y }))}
              testId="gradient-center-y"
            />
            <button
              type="button"
              className="btn btn--sm gradient-editor__inline-button"
              onClick={() => commit(setCenter(value, { ...DEFAULT_GRADIENT_CENTER }))}
              disabled={shown.center.x === DEFAULT_GRADIENT_CENTER.x && shown.center.y === DEFAULT_GRADIENT_CENTER.y}
              data-testid="gradient-center-reset"
            >
              Sentrer
            </button>
          </div>
        )}
        <div className="gradient-editor__fields">
          <label className="gradient-number">
            <span className="gradient-number__label">Proporsjoner</span>
            <select
              className="select"
              value={choice}
              data-testid="gradient-aspect"
              onChange={(event) => {
                const next = event.target.value as AspectChoice
                setCustomAspect(next === 'custom')
                commit(
                  setAspectRatio(value, next === 'object' ? null : next === 'square' ? 1 : objectAspect),
                )
              }}
            >
              <option value="object">Følger objektet</option>
              <option value="square">Kvadratisk</option>
              <option value="custom">Egne</option>
            </select>
          </label>
          {choice === 'custom' && (
            <NumberField
              label="Bredde per høyde"
              value={customRatio}
              step={0.1}
              format={formatRatio}
              onCommit={(ratio) => commit(setAspectRatio(value, ratio))}
              testId="gradient-aspect-ratio"
            />
          )}
        </div>
      </fieldset>
    </div>
  )
}

/** Den valgte fargen: fargen selv, intervallet den er ensfarget i, rekkefølgen og fjerning. */
function StopPanel({
  gradient,
  index,
  onCommit,
  onRemove,
  onMove,
}: {
  gradient: Gradient
  index: number
  onCommit: (gradient: Gradient) => void
  onRemove: () => void
  onMove: (to: number) => void
}) {
  const stop = gradient.stops[index]
  const last = gradient.stops.length - 1
  return (
    <fieldset className="gradient-editor__panel" data-testid="gradient-stop-panel">
      <legend>{`Farge ${index + 1} av ${last + 1}`}</legend>
      <div className="gradient-editor__fields">
        <Popover.Root>
          <Popover.Trigger asChild>
            <button type="button" className="btn color-trigger" aria-label="Velg farge" data-testid="gradient-stop-color">
              <span className="color-trigger__chip" style={{ background: stop.color }} />
              <span className="color-trigger__label">{stop.color}</span>
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content className="popover" sideOffset={6}>
              <ColorSwatchGrid value={stop.color} onSelect={(color) => onCommit(setStopColor(gradient, index, color))} />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <NumberField
          label="Fra"
          unit="%"
          value={stop.start}
          disabled={index === 0}
          onCommit={(start) => onCommit(setStopInterval(gradient, index, start, stop.end))}
          testId="gradient-stop-start"
        />
        <NumberField
          label="Til"
          unit="%"
          value={stop.end}
          disabled={index === last}
          onCommit={(end) => onCommit(setStopInterval(gradient, index, stop.start, end))}
          testId="gradient-stop-end"
        />
      </div>
      <div className="gradient-editor__actions">
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => onMove(index - 1)}
          disabled={index === 0}
          data-testid="gradient-stop-earlier"
        >
          Flytt fram
        </button>
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => onMove(index + 1)}
          disabled={index === last}
          data-testid="gradient-stop-later"
        >
          Flytt bak
        </button>
        <button
          type="button"
          className="btn btn--sm"
          onClick={onRemove}
          disabled={last + 1 <= MIN_GRADIENT_STOPS}
          data-testid="gradient-stop-remove"
        >
          Fjern
        </button>
      </div>
    </fieldset>
  )
}

