/**
 * Én bevegelse med en glidebryter: pekeren ned til den slippes, eller en
 * piltast ned til den slippes. Felles for alle glidebrytere der bevegelsen er
 * ett utkast og blir ett angresteg (`MeshSlider`, `SurfaceEffectSlider`).
 *
 * Avbryter nettleseren bevegelsen (rulling, tapt grep), kalles `onCancel`.
 */

import type { InputHTMLAttributes } from 'react'

/** Tastene som flytter en glidebryter. */
const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'])

export interface SliderGesture {
  /** En bevegelse begynner (pekeren eller en tast ned). */
  onStart: () => void
  /** Bevegelsen er sluppet: utkastet blir én endring. */
  onRelease: () => void
  /** Nettleseren avbrøt bevegelsen: utkastet legges tilbake. */
  onCancel: () => void
}

/** Hendelsene på `<input type="range">` som gjør en bevegelse til `onStart` … `onRelease`. */
export function sliderGestureProps({ onStart, onRelease, onCancel }: SliderGesture): InputHTMLAttributes<HTMLInputElement> {
  return {
    onPointerDown: onStart,
    onPointerUp: onRelease,
    onPointerCancel: onCancel,
    onLostPointerCapture: onCancel,
    // En tast som holdes, gjentas: bevegelsen begynner bare ved det første trykket.
    onKeyDown: (event) => {
      if (SLIDER_KEYS.has(event.key) && !event.repeat) onStart()
    },
    // Bare tasten som beveger, slipper; Escape som legger tilbake, gjør det ikke.
    onKeyUp: (event) => {
      if (SLIDER_KEYS.has(event.key)) onRelease()
    },
    onBlur: onRelease,
  }
}
