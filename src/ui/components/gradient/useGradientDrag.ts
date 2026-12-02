/**
 * Ett drag i gradienteditoren – et håndtak på stripen, sentrum i
 * forhåndsvisningen, vinkelhjulet – som én endring.
 *
 * Mens pekeren er nede er gradienten et utkast: den tegnes overalt i
 * editoren (og hos den som har bedt om forhåndsvisning) uten å være lagret.
 * Hvert trinn regnes ut på nytt fra gradienten slik den var da draget begynte
 * og hvor pekeren er nå (`compute`), så å dra fram og tilbake aldri samler opp
 * avrundinger. Først når pekeren slippes, får eieren den nye gradienten – én
 * gang, og bare om noe faktisk er endret. Det er det som gjør ett drag til ett
 * angresteg. Escape, eller at nettleseren avbryter pekeren, legger alt tilbake.
 *
 * Det samme gjelder mus, penn og berøring: alt er pekerhendelser, og
 * håndtakene har `touch-action: none`, så et drag på en telefon flytter
 * håndtaket i stedet for å rulle siden.
 */

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { sameFill } from '../../../domain/fill'
import type { Gradient } from '../../../domain/gradient'

/** Hvor pekeren er, og hvor langt den er flyttet siden draget begynte, i skjermpiksler. */
export interface DragPointer {
  x: number
  y: number
  dx: number
  dy: number
  shift: boolean
}

export type DragCompute = (base: Gradient, pointer: DragPointer) => Gradient

export interface GradientDrag {
  /** Gradienten slik den skal vises nå: utkastet under et drag, ellers verdien. */
  shown: Gradient
  dragging: boolean
  /** Start et drag fra et trykk. `compute` kalles også for selve trykket. */
  begin: (event: ReactPointerEvent<Element>, compute: DragCompute, options?: { applyAtStart?: boolean }) => void
}

interface Active {
  base: Gradient
  startX: number
  startY: number
  compute: DragCompute
  latest: Gradient
  detach: () => void
}

export function useGradientDrag(
  value: Gradient,
  onChange: (gradient: Gradient) => void,
  onPreview?: (gradient: Gradient | null) => void,
): GradientDrag {
  const [draft, setDraft] = useState<Gradient | null>(null)
  const active = useRef<Active | null>(null)
  // Lest av lytterne, som lever lenger enn renderen som laget dem.
  const latest = useRef({ onChange, onPreview })
  useEffect(() => {
    latest.current = { onChange, onPreview }
  })

  const finish = useCallback((commit: boolean) => {
    const state = active.current
    if (!state) return
    active.current = null
    state.detach()
    setDraft(null)
    latest.current.onPreview?.(null)
    if (commit && !sameFill(state.latest, state.base)) latest.current.onChange(state.latest)
  }, [])

  // Et drag som pågår når editoren forsvinner, slippes uten å lagre.
  useEffect(() => () => finish(false), [finish])

  const begin = useCallback<GradientDrag['begin']>(
    (event, compute, options = {}) => {
      if (active.current || (event.pointerType === 'mouse' && event.button !== 0)) return
      event.preventDefault()
      event.stopPropagation()
      const target = event.currentTarget as Element
      target.setPointerCapture?.(event.pointerId)
      const pointerId = event.pointerId
      const step = (clientX: number, clientY: number, shift: boolean) => {
        const state = active.current
        if (!state) return
        const next = state.compute(state.base, {
          x: clientX,
          y: clientY,
          dx: clientX - state.startX,
          dy: clientY - state.startY,
          shift,
        })
        if (sameFill(next, state.latest)) return
        state.latest = next
        setDraft(next)
        latest.current.onPreview?.(next)
      }
      const move = (moved: PointerEvent) => {
        if (moved.pointerId === pointerId) step(moved.clientX, moved.clientY, moved.shiftKey)
      }
      const up = (released: PointerEvent) => {
        if (released.pointerId === pointerId) finish(true)
      }
      const cancel = (cancelled: PointerEvent) => {
        if (cancelled.pointerId === pointerId) finish(false)
      }
      // Escape tilhører draget, ikke dialogen editoren står i: fanget før den.
      const key = (pressed: KeyboardEvent) => {
        if (pressed.key !== 'Escape') return
        pressed.preventDefault()
        pressed.stopPropagation()
        finish(false)
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', cancel)
      window.addEventListener('keydown', key, true)
      active.current = {
        base: value,
        startX: event.clientX,
        startY: event.clientY,
        compute,
        latest: value,
        detach: () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', cancel)
          window.removeEventListener('keydown', key, true)
        },
      }
      if (options.applyAtStart) step(event.clientX, event.clientY, event.shiftKey)
    },
    [value, finish],
  )

  return { shown: draft ?? value, dragging: draft !== null, begin }
}

/**
 * Hvor langt en piltast flytter et håndtak: ett trinn, ti med Shift og et
 * tidels med Alt. `null` for en tast som ikke flytter. Opp og høyre øker.
 */
export function arrowStep(event: { key: string; shiftKey: boolean; altKey: boolean }, unit = 1): number | null {
  const direction =
    event.key === 'ArrowRight' || event.key === 'ArrowUp'
      ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
        ? -1
        : 0
  if (direction === 0) return null
  const size = event.shiftKey ? unit * 10 : event.altKey ? unit / 10 : unit
  return direction * size
}
