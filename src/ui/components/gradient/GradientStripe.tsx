/**
 * Gradientstripen: aksen fra 0 til 100 % med alle håndtakene.
 *
 * Tre spor, ovenfra og ned:
 *
 *  - **Overgangene.** Hver overgang er et felt mellom to farger som kan dras
 *    som en helhet, med en kant i hver ende (som er kanten av fargens
 *    intervall) og en rombe for midtpunktet. En skarp overgang vises like
 *    bred som en smal, så kantene kan tas tak i og trekkes fra hverandre.
 *  - **Selve stripen**, tegnet med den samme `fillCss` som alt annet. Et
 *    dobbeltklikk legger til en farge der.
 *  - **Fargene.** Ett håndtak per farge, med intervallet den er ensfarget i
 *    tegnet som en strek under stripen.
 *
 * Hvert håndtak er et fokuserbart element med rollen `slider` som piltastene
 * flytter. Hva et drag eller en tast gjør med gradienten, står i
 * `gradientEdit.ts`; her er bare hvor på skjermen det er.
 */

import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { useRef } from 'react'
import { fillCss, fillTextColor } from '../../../domain/fill'
import { transitionWidth, type Gradient } from '../../../domain/gradient'
import {
  moveStop,
  moveStopEdge,
  moveTransition,
  setMidpoint,
  stopHandlePosition,
  type StopEdge,
} from '../../../domain/gradientEdit'
import { formatPercent } from './format'
import { arrowStep, type DragCompute } from './useGradientDrag'

export type GradientSelection = { kind: 'stop'; index: number } | { kind: 'transition'; index: number }

export interface GradientStripeProps {
  gradient: Gradient
  selection: GradientSelection
  onSelect: (selection: GradientSelection) => void
  /** Start et drag; gradienten regnes ut fra stripens bredde i piksler. */
  onDrag: (event: ReactPointerEvent<Element>, compute: DragCompute) => void
  /** Én endring fra tastaturet: ett angresteg per tastetrykk. */
  onCommit: (gradient: Gradient) => void
  onAdd: (position: number) => void
  onRemove: (index: number) => void
}

/** Den smaleste en overgang tegnes, så kantene alltid kan tas tak i. */
const MIN_TRANSITION_PX = 14

export function GradientStripe({
  gradient,
  selection,
  onSelect,
  onDrag,
  onCommit,
  onAdd,
  onRemove,
}: GradientStripeProps) {
  const bar = useRef<HTMLDivElement>(null)
  const { stops, midpoints } = gradient
  const last = stops.length - 1

  /** Prosentpoeng per skjermpiksel langs stripen, målt når draget begynner. */
  const percentPerPixel = (): number => {
    const width = bar.current?.getBoundingClientRect().width ?? 0
    return width > 0 ? 100 / width : 0
  }

  const drag = (event: ReactPointerEvent<Element>, selected: GradientSelection, compute: (base: Gradient, delta: number) => Gradient) => {
    onSelect(selected)
    const scale = percentPerPixel()
    onDrag(event, (base, pointer) => compute(base, pointer.dx * scale))
  }

  const keys = (
    event: ReactKeyboardEvent<Element>,
    selected: GradientSelection,
    apply: (delta: number) => Gradient,
  ) => {
    const delta = arrowStep(event)
    if (delta === null) return
    event.preventDefault()
    onSelect(selected)
    onCommit(apply(delta))
  }

  const stripe = fillCss({ ...gradient, type: 'linear', angle: 90, aspectRatio: null })

  return (
    <div className="gradient-stripe" data-testid="gradient-stripe">
      <div className="gradient-stripe__track gradient-stripe__track--transitions">
        {stops.slice(0, -1).map((stop, index) => {
          const from = stop.end
          const to = stops[index + 1].start
          const width = transitionWidth(gradient, index)
          const middle = (from + to) / 2
          const selected = selection.kind === 'transition' && selection.index === index
          const at: GradientSelection = { kind: 'transition', index }
          const edge = (side: StopEdge) => {
            const owner = side === 'end' ? index : index + 1
            const position = side === 'end' ? from : to
            return (
              <div
                key={side}
                role="slider"
                tabIndex={0}
                className={`gradient-stripe__edge gradient-stripe__edge--${side === 'end' ? 'left' : 'right'}`}
                style={
                  {
                    left:
                      side === 'end'
                        ? `min(${from}%, calc(${middle}% - ${MIN_TRANSITION_PX / 2}px))`
                        : `max(${to}%, calc(${middle}% + ${MIN_TRANSITION_PX / 2}px))`,
                  } as CSSProperties
                }
                aria-label={`Overgang ${index + 1}, ${side === 'end' ? 'start' : 'slutt'}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={position}
                aria-valuetext={formatPercent(position)}
                data-testid={`gradient-edge-${index}-${side === 'end' ? 'from' : 'to'}`}
                onPointerDown={(event) =>
                  drag(event, at, (base, delta) => moveStopEdge(base, owner, side, position + delta))
                }
                onKeyDown={(event) =>
                  keys(event, at, (delta) => moveStopEdge(gradient, owner, side, position + delta))
                }
              />
            )
          }
          return (
            <div key={index} className="gradient-stripe__transition-group">
              <div
                role="slider"
                tabIndex={0}
                className={
                  selected ? 'gradient-stripe__transition gradient-stripe__transition--selected' : 'gradient-stripe__transition'
                }
                style={{
                  left: `min(${from}%, calc(${middle}% - ${MIN_TRANSITION_PX / 2}px))`,
                  width: `max(${width}%, ${MIN_TRANSITION_PX}px)`,
                }}
                aria-label={`Overgang ${index + 1}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={middle}
                aria-valuetext={`${formatPercent(from)} til ${formatPercent(to)}`}
                data-testid={`gradient-transition-${index}`}
                onPointerDown={(event) => drag(event, at, (base, delta) => moveTransition(base, index, delta))}
                onKeyDown={(event) => keys(event, at, (delta) => moveTransition(gradient, index, delta))}
              />
              {edge('end')}
              {edge('start')}
              {width > 0 && (
                <div
                  role="slider"
                  tabIndex={0}
                  className="gradient-stripe__midpoint"
                  style={{ left: `${from + (width * midpoints[index]) / 100}%` }}
                  aria-label={`Midtpunkt i overgang ${index + 1}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={midpoints[index]}
                  aria-valuetext={formatPercent(midpoints[index])}
                  data-testid={`gradient-midpoint-${index}`}
                  onPointerDown={(event) => {
                    onSelect(at)
                    const scale = percentPerPixel()
                    const start = midpoints[index]
                    // Midtpunktet er i prosent av overgangen, ikke av aksen.
                    onDrag(event, (base, pointer) =>
                      setMidpoint(base, index, start + (pointer.dx * scale * 100) / width),
                    )
                  }}
                  onKeyDown={(event) =>
                    keys(event, at, (delta) => setMidpoint(gradient, index, midpoints[index] + delta))
                  }
                />
              )}
            </div>
          )
        })}
      </div>
      <div
        ref={bar}
        className="gradient-stripe__bar"
        style={{ background: stripe }}
        data-testid="gradient-stripe-bar"
        onDoubleClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          if (box.width > 0) onAdd(((event.clientX - box.left) / box.width) * 100)
        }}
      />
      <div className="gradient-stripe__track gradient-stripe__track--stops">
        {stops.map((stop, index) => {
          const selected = selection.kind === 'stop' && selection.index === index
          const at: GradientSelection = { kind: 'stop', index }
          const handle = stopHandlePosition(gradient, index)
          return (
            <div key={index} className="gradient-stripe__stop-group">
              {stop.end > stop.start && (
                <span
                  className="gradient-stripe__interval"
                  style={{ left: `${stop.start}%`, width: `${stop.end - stop.start}%` }}
                  aria-hidden="true"
                />
              )}
              <div
                role="slider"
                tabIndex={0}
                className={selected ? 'gradient-stripe__stop gradient-stripe__stop--selected' : 'gradient-stripe__stop'}
                style={{ left: `${handle}%`, background: stop.color, color: fillTextColor(stop.color) }}
                aria-label={`Farge ${index + 1} av ${stops.length}, ${stop.color}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={handle}
                aria-valuetext={
                  stop.start === stop.end
                    ? formatPercent(stop.start)
                    : `${formatPercent(stop.start)} til ${formatPercent(stop.end)}`
                }
                data-testid={`gradient-stop-${index}`}
                data-color={stop.color}
                onPointerDown={(event) => drag(event, at, (base, delta) => moveStop(base, index, delta))}
                onKeyDown={(event) => {
                  if ((event.key === 'Delete' || event.key === 'Backspace') && last > 1) {
                    event.preventDefault()
                    onRemove(index)
                    return
                  }
                  keys(event, at, (delta) => moveStop(gradient, index, delta))
                }}
                onFocus={() => onSelect(at)}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}
