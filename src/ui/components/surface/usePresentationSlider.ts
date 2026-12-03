/**
 * En glidebryter som endrer presentasjonen: hver bevegelse er ett utkast som
 * vises på lerretet med den samme kommandoen som lagrer (`showPreview`), og
 * blir én endring – ett angresteg – når den slippes. Escape under bevegelsen
 * legger utkastet tilbake, og resten av den samme bevegelsen gjør ingenting.
 *
 * En endring som kommer uten en bevegelse rundt seg (et hjelpemiddel som
 * setter verdien direkte), lagres med en gang.
 */

import { useEffect, useRef } from 'react'
import type { Result } from '../../../domain/result'
import type { Presentation } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'
import { claimEscape } from '../gradient/claimEscape'
import type { SliderGesture } from '../sliderGesture'

type Command<T> = (presentation: Presentation, value: T) => Result<Presentation>

interface Gesture<T> {
  /** `moving`: et utkast kan vises. `cancelled`: Escape er trykket, resten av bevegelsen gjør ingenting. */
  phase: 'idle' | 'moving' | 'cancelled'
  value: T | null
  releaseEscape: (() => void) | null
}

export interface PresentationSlider<T> extends SliderGesture {
  /** Ett trinn i bevegelsen: vises, men lagres ikke ennå. */
  onAdjust: (value: T) => void
}

export function usePresentationSlider<T>(label: string, command: Command<T>): PresentationSlider<T> {
  const gesture = useRef<Gesture<T>>({ phase: 'idle', value: null, releaseEscape: null })
  const latest = useRef(command)
  useEffect(() => {
    latest.current = command
  })
  const store = useEditorStore.getState

  const end = (phase: Gesture<T>['phase']) => {
    gesture.current.releaseEscape?.()
    gesture.current = { phase, value: null, releaseEscape: null }
    store().showPreview(null)
  }

  // Et utkast som står igjen når kontrollen forsvinner, legges tilbake.
  useEffect(
    () => () => {
      if (gesture.current.phase !== 'moving') return
      gesture.current.releaseEscape?.()
      useEditorStore.getState().showPreview(null)
    },
    [],
  )

  return {
    onStart: () => {
      if (gesture.current.phase !== 'idle') return
      gesture.current = {
        phase: 'moving',
        value: null,
        // Escape tilhører bevegelsen, ikke dialogen eller panelet den står i.
        releaseEscape: claimEscape(() => {
          if (gesture.current.phase !== 'moving') return false
          end('cancelled')
          return true
        }),
      }
    },
    onAdjust: (value) => {
      const { phase } = gesture.current
      if (phase === 'cancelled') return
      if (phase === 'idle') {
        store().run(label, (current) => latest.current(current, value))
        return
      }
      gesture.current.value = value
      store().showPreview((current) => latest.current(current, value))
    },
    onRelease: () => {
      const { phase, value } = gesture.current
      if (phase === 'idle') return
      end('idle')
      if (phase === 'moving' && value !== null) store().run(label, (current) => latest.current(current, value))
    },
    onCancel: () => {
      if (gesture.current.phase !== 'idle') end('idle')
    },
  }
}
