/**
 * How a pointer press turns into a drag.
 *
 * dnd-kit resolves one activation constraint per sensor, but a single editor
 * holds two kinds of drag surface with opposite needs. A dedicated handle
 * should drag on the first millimetre of movement — there is nothing else it
 * could mean. A surface that *also* answers a click — a slide in the filmstrip
 * navigates to that slide — must not: a press that wobbles a pixel must stay a
 * click, and on a touch screen a swipe across it must still scroll the strip.
 *
 * So the constraint is read from the DOM the press landed on rather than fixed
 * on the sensor: any element may carry `data-drag-activation`, and the nearest
 * one wins. The sensor knows nothing about slides, sandbox items or anything
 * else it might one day carry — it reads an attribute, and the component that
 * owns the surface decides what that surface means.
 *
 * And the constraint depends on what pressed. A mouse has no swipe to protect,
 * so a surface drags as soon as the pointer has clearly moved; a finger has to
 * rest first, or every scroll of the strip would pick up a slide.
 */

import {
  PointerSensor,
  useSensor,
  type Modifier,
  type PointerActivationConstraint,
  type PointerSensorOptions,
  type PointerSensorProps,
  type SensorDescriptor,
} from '@dnd-kit/core'
import { DRAG_THRESHOLDS } from '../components/reorderDrag'

export const DRAG_ACTIVATION_ATTRIBUTE = 'data-drag-activation'

/** One activation per kind of pointer: a mouse or pen, and a finger. */
interface Activation {
  pointer: PointerActivationConstraint
  touch: PointerActivationConstraint
}

const IMMEDIATE: PointerActivationConstraint = { distance: 4 }

export const DRAG_ACTIVATION = {
  /** A handle and nothing else: the smallest movement is a drag. */
  immediate: { pointer: IMMEDIATE, touch: IMMEDIATE },
  /**
   * A surface that also answers a click. A mouse drags it once it has moved
   * further than a click wobbles; a finger has to hold it first, and moving
   * away during the hold is a swipe, which scrolls instead.
   */
  surface: {
    pointer: { distance: DRAG_THRESHOLDS.mouseMove },
    touch: {
      delay: DRAG_THRESHOLDS.holdMs,
      tolerance: DRAG_THRESHOLDS.holdMove,
    },
  },
} as const satisfies Record<string, Activation>

export type DragActivation = keyof typeof DRAG_ACTIVATION

function isActivation(value: string | null): value is DragActivation {
  return value !== null && value in DRAG_ACTIVATION
}

/** The activation the pressed element asks for, if any element in its line does. */
function activationFor(event: Event): PointerActivationConstraint | undefined {
  const target = event.target
  if (!(target instanceof Element)) return undefined
  const host = target.closest(`[${DRAG_ACTIVATION_ATTRIBUTE}]`)
  const asked = host?.getAttribute(DRAG_ACTIVATION_ATTRIBUTE) ?? null
  if (!isActivation(asked)) return undefined
  const touch = 'pointerType' in event && event.pointerType === 'touch'
  return DRAG_ACTIVATION[asked][touch ? 'touch' : 'pointer']
}

/**
 * The pointer sensor, with the activation constraint taken from the surface
 * that was pressed. Anything that asks for nothing keeps the constraint the
 * sensor was configured with.
 *
 * Et dra stopper bare klikket det selv ender med. dnd-kit stopper alle klikk
 * en liten stund etter et dra – nettleseren sender ett der pekeren ble sluppet
 * – men løfter vakten på en tidtaker, og tidtakeren venter bak arbeidet
 * slippet setter i gang. Et klikk personen allerede har begynt på et annet
 * sted, er ikke dragets, og ble kastet: det første trykket på en meny rett
 * etter et dra gjorde ingenting. Derfor løftes vakten også så snart et nytt
 * trykk eller tastetrykk starter, noe dragets eget klikk aldri har.
 */
export class SurfacePointerSensor extends PointerSensor {
  constructor(props: PointerSensorProps) {
    const asked = activationFor(props.event)
    let release = (): void => undefined
    const thenRelease = (done: () => void) => (): void => {
      done()
      release()
    }
    super({
      ...props,
      ...(asked ? { options: { ...props.options, activationConstraint: asked } } : {}),
      onEnd: thenRelease(props.onEnd),
      onCancel: thenRelease(props.onCancel),
    })
    release = () => releaseClickGuardOnNextInput(this)
  }
}

/** Det en ny handling begynner med, før klikket sitt. */
const NEW_INPUT = ['pointerdown', 'keydown'] as const

/**
 * Løft sensorens klikkvakt når neste handling begynner.
 *
 * Vakten er dnd-kits egne lyttere, som biblioteket ikke gjør tilgjengelige.
 * Flytter en senere versjon dem, gjør dette ingenting, og vakten slutter på
 * tidtakeren som før.
 */
function releaseClickGuardOnNextInput(sensor: PointerSensor): void {
  const guard = (sensor as unknown as { documentListeners?: { removeAll?: unknown } }).documentListeners
  const removeAll = guard?.removeAll
  if (typeof removeAll !== 'function') return
  const lift = (): void => {
    removeAll.call(guard)
    for (const type of NEW_INPUT) window.removeEventListener(type, lift, true)
  }
  for (const type of NEW_INPUT) window.addEventListener(type, lift, true)
}

/**
 * The pointer sensor every sortable surface uses, configured once.
 *
 * Its default is a handle's (`immediate`); a surface that also answers a click
 * asks for more on its own element. A list that wants keys as well adds the
 * keyboard sensor beside it.
 */
export function useSurfacePointerSensor(): SensorDescriptor<PointerSensorOptions> {
  const options: PointerSensorOptions = { activationConstraint: DRAG_ACTIVATION.immediate.pointer }
  return useSensor(SurfacePointerSensor, options)
}

/**
 * A row moves only up and down, and only as far as its list goes: it stops at
 * the first place and the last instead of being carried on past them, where it
 * would make what the list sits in scroll on for ever. The bounds are the
 * list's own — the row's parent — and both rectangles are measured at the
 * lift, so scrolling changes neither side of the comparison.
 */
export const withinTheList: Modifier = ({ transform, draggingNodeRect, containerNodeRect }) => {
  if (!draggingNodeRect || !containerNodeRect) return { ...transform, x: 0 }
  const highest = containerNodeRect.top - draggingNodeRect.top
  const lowest = containerNodeRect.bottom - draggingNodeRect.bottom
  return { ...transform, x: 0, y: Math.min(Math.max(transform.y, highest), lowest) }
}
