/**
 * En glidebryter som endrer presentasjonen: hver bevegelse er ett utkast som
 * vises på lerretet med den samme kommandoen som lagrer (`showPreview`), og
 * blir én endring – ett angresteg – når den slippes.
 *
 * En bevegelse er bundet til det den begynte på: dokumentet slik det sto,
 * målet (`target`, som kortet og egenskapen) og kommandoen for det målet.
 * Endres dokumentet utenfra, bes det om angre eller gjør om, eller byttes
 * målet mens bevegelsen pågår, legges utkastet tilbake, og resten av den samme
 * bevegelsen gjør ingenting. Det samme gjør Escape, og at nettleseren avbryter
 * pekeren (rulling, tapt grep). Bevegelsen er over når pekeren eller tasten
 * slippes, eller en ny begynner; den neste virker som vanlig.
 *
 * En bevegelse som ender der den begynte, lagrer ingenting. En endring som
 * kommer uten en bevegelse rundt seg (et hjelpemiddel som setter verdien
 * direkte), lagres med en gang.
 */

import { useEffect, useRef } from 'react'
import type { Result } from '../../../domain/result'
import type { Presentation } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'
import { claimEscape } from '../gradient/claimEscape'
import type { SliderGesture } from '../sliderGesture'

type Command<T> = (presentation: Presentation, value: T) => Result<Presentation>

export interface PresentationSliderOptions<T> {
  /** Verdien som vises nå: en bevegelse som ender her, lagrer ingenting. */
  value: T
  /** Hva glidebryteren endrer, som en nøkkel. Et nytt mål avbryter en bevegelse som pågår. */
  target: string
}

/** Det en bevegelse begynte på, og det den er bundet til. */
interface Start<T> {
  presentation: Presentation | null
  history: number
  target: string
  command: Command<T>
  value: T
}

interface Gesture<T> {
  /** `moving`: et utkast kan vises. `cancelled`: avbrutt, resten av bevegelsen gjør ingenting. */
  phase: 'idle' | 'moving' | 'cancelled'
  value: T | null
  start: Start<T> | null
  /** Rydder opp det bevegelsen holder: Escape, lyttingen på dokumentet og på pekeren. */
  detach: () => void
}

export interface PresentationSlider<T> extends SliderGesture {
  /** Ett trinn i bevegelsen: vises, men lagres ikke ennå. */
  onAdjust: (value: T) => void
}

const IDLE = { phase: 'idle', value: null, start: null, detach: () => undefined } as const

export function usePresentationSlider<T>(
  label: string,
  command: Command<T>,
  { value, target }: PresentationSliderOptions<T>,
): PresentationSlider<T> {
  const gesture = useRef<Gesture<T>>({ ...IDLE })
  const latest = useRef({ command, value, target })
  useEffect(() => {
    latest.current = { command, value, target }
  })
  const store = useEditorStore.getState

  /** Om dokumentet, historikken og målet fortsatt er det bevegelsen begynte på. */
  const bound = (start: Start<T>) => {
    const state = store()
    return (
      state.presentation === start.presentation &&
      state.historyRequests === start.history &&
      latest.current.target === start.target
    )
  }

  const end = (phase: 'idle' | 'cancelled') => {
    gesture.current.detach()
    gesture.current = { ...IDLE, phase }
    store().showPreview(null)
    // Resten av en avbrutt pekerbevegelse er over når pekeren slippes, hvor den enn er.
    if (phase === 'cancelled') {
      const over = () => {
        if (gesture.current.phase === 'cancelled') gesture.current = { ...IDLE }
      }
      window.addEventListener('pointerup', over, { once: true })
      gesture.current.detach = () => window.removeEventListener('pointerup', over)
    }
  }

  // Et nytt mål – et annet kort, en annen flate – avbryter bevegelsen på det forrige.
  useEffect(() => {
    const { phase, start } = gesture.current
    if (phase === 'moving' && start && start.target !== target) end('cancelled')
  })

  // Et utkast som står igjen når kontrollen forsvinner, legges tilbake.
  useEffect(
    () => () => {
      if (gesture.current.phase === 'idle') return
      gesture.current.detach()
      if (gesture.current.phase === 'moving') useEditorStore.getState().showPreview(null)
      gesture.current = { ...IDLE }
    },
    [],
  )

  return {
    onStart: () => {
      if (gesture.current.phase === 'moving') return
      // En ny bevegelse: det som var igjen av en avbrutt, er over.
      gesture.current.detach()
      const state = store()
      const start: Start<T> = {
        presentation: state.presentation,
        history: state.historyRequests,
        target: latest.current.target,
        command: latest.current.command,
        value: latest.current.value,
      }
      // Dokumentet endret utenfra, eller et angre eller gjør om bedt om: utkastet er foreldet.
      const unwatch = useEditorStore.subscribe((next) => {
        if (next.presentation !== start.presentation || next.historyRequests !== start.history) end('cancelled')
      })
      // Escape tilhører bevegelsen, ikke dialogen eller panelet den står i.
      const releaseEscape = claimEscape(() => {
        if (gesture.current.phase !== 'moving') return false
        end('cancelled')
        return true
      })
      gesture.current = {
        phase: 'moving',
        value: null,
        start,
        detach: () => {
          unwatch()
          releaseEscape()
        },
      }
    },
    onAdjust: (next) => {
      const { phase, start } = gesture.current
      if (phase === 'cancelled') return
      if (phase === 'idle' || !start) {
        if (!Object.is(next, latest.current.value)) store().run(label, (current) => latest.current.command(current, next))
        return
      }
      if (!bound(start)) {
        end('cancelled')
        return
      }
      gesture.current.value = next
      store().showPreview((current) => start.command(current, next))
    },
    onRelease: () => {
      const { phase, start, value: next } = gesture.current
      if (phase === 'idle') return
      const save = phase === 'moving' && start !== null && next !== null && !Object.is(next, start.value) && bound(start)
      end('idle')
      if (save) store().run(label, (current) => start.command(current, next))
    },
    onCancel: () => {
      if (gesture.current.phase === 'moving') end('cancelled')
    },
  }
}
