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
 *
 * Alle endringer i editoren går gjennom `commit` her, ikke bare dragene. Det
 * er slik et drag vet hva det skal begynne fra: et tall som var skrevet i et
 * felt, lagres i det øyeblikket draget begynner (feltet mister fokus), og
 * draget regner fra den lagrede gradienten, ikke fra den eieren ennå ikke har
 * gitt tilbake. Endres verdien utenfra mens et drag pågår – angre, gjør om,
 * en annen fane – avbrytes draget, så det aldri legger en gammel gradient
 * over en nyere. Et angre som venter mens siden det gjelder vises, avbryter
 * det også: eieren teller dem (`interruptions`).
 */

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { sameFill, type GradientFill } from '../../../domain/fill'
import { claimEscape } from './claimEscape'

/** Hvor pekeren er, og hvor langt den er flyttet siden draget begynte, i skjermpiksler. */
export interface DragPointer {
  x: number
  y: number
  dx: number
  dy: number
  shift: boolean
}

export type DragCompute<T extends GradientFill> = (base: T, pointer: DragPointer) => T

export interface DragOptions {
  /** Regn ut gradienten for selve trykket også, ikke bare for bevegelsene etter. */
  applyAtStart?: boolean
  /** Et trykk som verken flyttet pekeren eller endret noe. */
  onTap?: (point: { x: number; y: number }) => void
}

export type BeginDrag<T extends GradientFill> = (
  event: ReactPointerEvent<Element>,
  compute: DragCompute<T>,
  options?: DragOptions,
) => void

export interface GradientDrag<T extends GradientFill> {
  /** Gradienten slik den skal vises nå: utkastet under et drag, ellers verdien. */
  shown: T
  dragging: boolean
  /** Start et drag fra et trykk. */
  begin: BeginDrag<T>
  /** Én ferdig endring som ikke er et drag; ingenting skjer om den ikke endrer noe. */
  commit: (gradient: T) => void
  /**
   * En glidende endring som ikke er et pekerdrag – en glidebryter som dras
   * eller holdes med en piltast – bundet til selve bevegelsen:
   *
   * - `startAdjust` når bevegelsen begynner (pekeren ned, en tast ned);
   * - `adjust` for hvert trinn: vises som utkast, som et drag;
   * - `release` når den slutter (pekeren opp, tasten opp, fokus borte): én endring;
   * - `cancelAdjust` når nettleseren avbryter den (rulling, tapt grep): ingenting lagres.
   *
   * Escape, angre og gjør om eller en endring utenfra legger utkastet
   * tilbake, og resten av den samme bevegelsen gjør ingenting før den er
   * avsluttet; den neste virker som vanlig.
   */
  startAdjust: () => void
  adjust: (gradient: T) => void
  release: () => void
  cancelAdjust: () => void
}

/** Så langt pekeren kan flytte seg (i piksler) og likevel være et trykk. */
const TAP_SLOP = 4

interface Active<T extends GradientFill> {
  base: T
  startX: number
  startY: number
  /** `null` for en glidende endring (`adjust`), som ikke regnes fra en peker. */
  compute: DragCompute<T> | null
  latest: T
  onTap?: (point: { x: number; y: number }) => void
  detach: () => void
}

export function useGradientDrag<T extends GradientFill>(
  value: T,
  onChange: (gradient: T) => void,
  onPreview?: (gradient: T | null) => void,
  interruptions = 0,
): GradientDrag<T> {
  const [draft, setDraft] = useState<T | null>(null)
  const active = useRef<Active<T> | null>(null)
  // En glidende endring er avbrutt, og resten av bevegelsen skal ikke telle.
  const adjustCancelled = useRef(false)
  // Lest av lytterne, som lever lenger enn renderen som laget dem.
  const latest = useRef({ onChange, onPreview })
  useEffect(() => {
    latest.current = { onChange, onPreview }
  })

  /** Verdien slik eieren sist ga den. */
  const latestValue = useRef(value)
  /**
   * Den siste endringen som er sendt til eieren og ennå ikke har kommet
   * tilbake som `value`. Et drag som begynner i mellomtiden, regner fra den.
   */
  const sent = useRef<T | null>(null)

  const commit = useCallback((next: T) => {
    const current = sent.current ?? latestValue.current
    if (sameFill(next, current)) return
    sent.current = next
    latest.current.onChange(next)
  }, [])

  const finish = useCallback(
    (save: boolean, tap?: { x: number; y: number }) => {
      const state = active.current
      if (!state) return
      active.current = null
      state.detach()
      setDraft(null)
      latest.current.onPreview?.(null)
      if (!save && state.compute === null) adjustCancelled.current = true
      if (!save) return
      if (!sameFill(state.latest, state.base)) commit(state.latest)
      else if (tap && Math.hypot(tap.x - state.startX, tap.y - state.startY) <= TAP_SLOP) state.onTap?.(tap)
    },
    [commit],
  )

  // En ny verdi som ikke er den draget begynte fra, er endret utenfra: draget avbrytes.
  useEffect(() => {
    latestValue.current = value
    sent.current = null
    const state = active.current
    if (state && !sameFill(value, state.base)) finish(false)
  }, [value, finish])

  // Et angre eller gjør om er bedt om: verdien er i ferd med å endres utenfra,
  // også før den er det (`interruptions`). Draget slippes uten å lagre.
  useEffect(() => finish(false), [interruptions, finish])

  // Et drag som pågår når editoren forsvinner, slippes uten å lagre.
  useEffect(() => () => finish(false), [finish])

  const begin = useCallback<BeginDrag<T>>(
    (event, compute, options = {}) => {
      if (active.current || (event.pointerType === 'mouse' && event.button !== 0)) return
      // Et tall som er skrevet og ikke lagret, lagres nå – på det det ble
      // skrevet for – før noe annet blir valgt eller dratt.
      const typing = document.activeElement
      if (typing instanceof HTMLInputElement) typing.blur()
      event.preventDefault()
      event.stopPropagation()
      const target = event.currentTarget as Element
      target.setPointerCapture?.(event.pointerId)
      const pointerId = event.pointerId
      const base = sent.current ?? latestValue.current
      const step = (clientX: number, clientY: number, shift: boolean) => {
        const state = active.current
        if (!state?.compute) return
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
        if (released.pointerId === pointerId) finish(true, { x: released.clientX, y: released.clientY })
      }
      // Avbrutt av nettleseren, eller håndtaket mistet pekeren før den ble sluppet.
      const cancel = (cancelled: PointerEvent) => {
        if (cancelled.pointerId === pointerId) finish(false)
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', cancel)
      target.addEventListener('lostpointercapture', cancel as EventListener)
      // Escape tilhører draget, ikke dialogen editoren står i.
      const releaseEscape = claimEscape(() => {
        finish(false)
        return true
      })
      active.current = {
        base,
        startX: event.clientX,
        startY: event.clientY,
        compute,
        latest: base,
        onTap: options.onTap,
        detach: () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', cancel)
          target.removeEventListener('lostpointercapture', cancel as EventListener)
          releaseEscape()
        },
      }
      if (options.applyAtStart) step(event.clientX, event.clientY, event.shiftKey)
    },
    [finish],
  )

  const startAdjust = useCallback(() => {
    // En ny bevegelse: en glidende endring som ikke er avsluttet, blir én endring først.
    if (active.current && !active.current.compute) finish(true)
    adjustCancelled.current = false
  }, [finish])

  const adjust = useCallback(
    (next: T) => {
      // Et pekerdrag som pågår, eier utkastet; en avbrutt bevegelse er over til den slutter.
      if (active.current?.compute || adjustCancelled.current) return
      if (!active.current) {
        const base = sent.current ?? latestValue.current
        active.current = {
          base,
          startX: 0,
          startY: 0,
          compute: null,
          latest: base,
          detach: claimEscape(() => {
            finish(false)
            return true
          }),
        }
      }
      const state = active.current
      if (sameFill(next, state.latest)) return
      active.current = { ...state, latest: next }
      setDraft(next)
      latest.current.onPreview?.(next)
    },
    [finish],
  )

  const release = useCallback(() => {
    if (adjustCancelled.current) adjustCancelled.current = false
    else if (active.current && !active.current.compute) finish(true)
  }, [finish])

  const cancelAdjust = useCallback(() => {
    if (active.current && !active.current.compute) finish(false)
    adjustCancelled.current = false
  }, [finish])

  return {
    shown: draft ?? value,
    dragging: draft !== null,
    begin,
    commit,
    startAdjust,
    adjust,
    release,
    cancelAdjust,
  }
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
