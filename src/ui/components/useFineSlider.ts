/**
 * En glidebryter som går saktere mens Shift holdes nede, så det er lett å
 * treffe riktig verdi også når den er smal og skalaen lang.
 *
 * Uten Shift er draget nettleserens eget: håndtaket følger pekeren. Fra Shift
 * trykkes, regnes verdien av hvor langt pekeren flyttes, og det gjelder ut
 * draget. Å slippe Shift gir full fart igjen derfra håndtaket står, ikke et
 * hopp til pekeren.
 */

import { useRef, type InputHTMLAttributes, type PointerEvent } from 'react'
import { sliderGestureProps, type SliderGesture } from './sliderGesture'

/** Farten med Shift, som andel av den vanlige. */
export const FINE_DRAG_SPEED = 0.2

interface Drag {
  x: number
  /** Verdien før den legges på nærmeste trinn, eller `null` mens nettleseren styrer draget. */
  value: number | null
}

export function useFineSlider(
  slider: SliderGesture & { onAdjust: (value: number) => void },
  { min, max, step }: { min: number; max: number; step: number },
): InputHTMLAttributes<HTMLInputElement> {
  const drag = useRef<Drag | null>(null)
  const gesture = sliderGestureProps(slider)
  const over = (end: () => void) => () => {
    drag.current = null
    end()
  }

  return {
    ...gesture,
    // Nettleseren flytter håndtaket til pekeren også etter Shift; det forslaget brukes ikke.
    onChange: (event) => {
      if (drag.current === null || drag.current.value === null) slider.onAdjust(Number(event.target.value))
    },
    onPointerDown: (event) => {
      drag.current = { x: event.clientX, value: null }
      slider.onStart()
    },
    onPointerMove: (event: PointerEvent<HTMLInputElement>) => {
      const { current } = drag
      if (!current) return
      const moved = event.clientX - current.x
      current.x = event.clientX
      if (current.value === null) {
        if (!event.shiftKey) return
        current.value = Number(event.currentTarget.value)
      }
      const speed = event.shiftKey ? FINE_DRAG_SPEED : 1
      const width = event.currentTarget.getBoundingClientRect().width
      const next = current.value + (moved / width) * (max - min) * speed
      current.value = Math.min(max, Math.max(min, next))
      slider.onAdjust(min + Math.round((current.value - min) / step) * step)
    },
    onPointerUp: over(slider.onRelease),
    onPointerCancel: over(slider.onCancel),
    onLostPointerCapture: over(slider.onCancel),
    onBlur: over(slider.onRelease),
  }
}
