/**
 * Forhåndsvisningen: gradienten i objektets egne proporsjoner, tegnet med den
 * samme `fillCss` som presentasjonen bruker – også beskjæringen når flaten har
 * egne proporsjoner.
 *
 * Den er også en kontroll. For en radiær gradient flytter et trykk eller et
 * drag sentrum dit pekeren er; for en lineær setter det vinkelen mot pekeren
 * fra midten (Shift gir hele 15 grader). Sentrum er et eget håndtak som
 * piltastene flytter.
 */

import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { fillCss } from '../../../domain/fill'
import type { Gradient } from '../../../domain/gradient'
import { angleTowards, setAngle, setCenter } from '../../../domain/gradientEdit'
import { formatPercent } from './format'
import { arrowStep, type DragCompute } from './useGradientDrag'

/** Trinnet vinkelen låses til med Shift. */
export const ANGLE_SNAP = 15

export function snapAngle(angle: number, snap: boolean): number {
  return snap ? Math.round(angle / ANGLE_SNAP) * ANGLE_SNAP : Math.round(angle * 100) / 100
}

export interface GradientPreviewProps {
  gradient: Gradient
  /** Objektets bredde/høyde. */
  aspect: number
  label: string
  onDrag: (event: ReactPointerEvent<Element>, compute: DragCompute, options?: { applyAtStart?: boolean }) => void
  onCommit: (gradient: Gradient) => void
}

export function GradientPreview({ gradient, aspect, label, onDrag, onCommit }: GradientPreviewProps) {
  const press = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    if (box.width === 0 || box.height === 0) return
    const compute: DragCompute =
      gradient.type === 'radial'
        ? (base, pointer) =>
            setCenter(base, {
              x: Math.round(((pointer.x - box.left) / box.width) * 10000) / 100,
              y: Math.round(((pointer.y - box.top) / box.height) * 10000) / 100,
            })
        : (base, pointer) =>
            setAngle(
              base,
              snapAngle(
                angleTowards({ x: box.left + box.width / 2, y: box.top + box.height / 2 }, pointer),
                pointer.shift,
              ),
            )
    onDrag(event, compute, { applyAtStart: true })
  }

  return (
    <div className="gradient-preview" data-testid="gradient-preview-frame">
      <div
        className={`gradient-preview__surface gradient-preview__surface--${gradient.type}`}
        style={{ '--gradient-aspect': String(aspect), background: fillCss(gradient) } as CSSProperties}
        role="img"
        aria-label={label}
        data-testid="gradient-preview"
        onPointerDown={press}
      >
        {gradient.type === 'radial' ? (
          <div
            role="slider"
            tabIndex={0}
            className="gradient-preview__center"
            style={{ left: `${gradient.center.x}%`, top: `${gradient.center.y}%` }}
            aria-label="Sentrum"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={gradient.center.x}
            aria-valuetext={`${formatPercent(gradient.center.x)} fra venstre, ${formatPercent(gradient.center.y)} ovenfra`}
            data-testid="gradient-center"
            onKeyDown={(event) => {
              const delta = arrowStep(event)
              if (delta === null) return
              event.preventDefault()
              const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown'
              // Opp på skjermen er mindre y.
              const { x, y } = gradient.center
              onCommit(setCenter(gradient, vertical ? { x, y: y - delta } : { x: x + delta, y }))
            }}
          />
        ) : (
          <span
            className="gradient-preview__direction"
            style={{ transform: `rotate(${gradient.angle}deg)` }}
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  )
}

/**
 * Vinkelen som et lite hjul: retningen gradienten går mot. Dra rundt, eller
 * bruk piltastene (Shift: 15 grader om gangen).
 */
export function AngleDial({
  angle,
  gradient,
  onDrag,
  onCommit,
}: {
  angle: number
  gradient: Gradient
  onDrag: GradientPreviewProps['onDrag']
  onCommit: (gradient: Gradient) => void
}) {
  return (
    <div
      role="slider"
      tabIndex={0}
      className="gradient-dial"
      aria-label="Vinkel"
      aria-valuemin={0}
      aria-valuemax={359.99}
      aria-valuenow={angle}
      aria-valuetext={`${angle} grader`}
      data-testid="gradient-angle-dial"
      onPointerDown={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
        onDrag(event, (base, pointer) => setAngle(base, snapAngle(angleTowards(centre, pointer), pointer.shift)), {
          applyAtStart: true,
        })
      }}
      onKeyDown={(event) => {
        const step = arrowStep({ ...event, altKey: false, shiftKey: false })
        if (step === null) return
        event.preventDefault()
        // Høyre og opp dreier med klokka.
        onCommit(setAngle(gradient, event.shiftKey ? snapAngle(angle + step * ANGLE_SNAP, true) : angle + step))
      }}
    >
      <span className="gradient-dial__hand" style={{ transform: `rotate(${angle}deg)` }} aria-hidden="true" />
    </div>
  )
}
