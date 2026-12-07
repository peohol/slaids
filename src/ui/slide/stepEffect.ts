/**
 * Presentasjonstrinnet på en sone (§ 24.1 E).
 *
 * Tilstanden regnes ut i domenet (`stepStateAt`); her blir den til attributter
 * og CSS-variabler på endesonens eget element (`.slide-zone`). Selve effekten
 * står i `slide.css` under «Presentasjonstrinn», og ingenting her rører
 * sonens rektangel: ingen størrelse, marg, transform eller display, så
 * geometri og innholdstilpasning er de samme i alle trinn.
 *
 * Faktoren legges aldri som opasitet på en forfader til et filterlag. Et
 * element med opasitet blir en egen gruppe for `backdrop-filter` under seg, og
 * uskarpheten ville da bare sett det som er tegnet inni gruppen – altså
 * ingenting. Stilarket legger derfor faktoren på sonen bare når sonen ikke har
 * noe filterlag, og ellers på de øverste delene uten filterlag under seg og på
 * filterlagene selv.
 */

import type { CSSProperties, HTMLAttributes } from 'react'
import type { ElementStepState } from '../../domain/presentationSteps'
import type { PageStep } from './SlideRenderContext'

/** Verdien i `data-step-state`. Testkrok og stilarkets nøkkel. */
export type ZoneStepState = 'visible' | 'hidden' | 'dimmed' | 'focused'

/** Det publikum ser av et element. Et element uten tilstand (luft, video, tom sone) er alltid synlig. */
export function zoneStepState(state: ElementStepState | undefined): ZoneStepState {
  if (!state) return 'visible'
  if (!state.visible) return 'hidden'
  if (state.dimmed) return 'dimmed'
  return state.focused ? 'focused' : 'visible'
}

type ZoneStepProps = Pick<HTMLAttributes<HTMLDivElement>, 'aria-hidden' | 'inert'> & {
  'data-step-state'?: ZoneStepState
  style?: CSSProperties
}

/**
 * Attributtene og variablene en sone får i et trinn, eller ingenting uten
 * trinn – da er sonen nøyaktig som før.
 *
 * Et skjult element er verken synlig, trykkbart eller lest opp (`inert`,
 * `aria-hidden`), men plassen står.
 */
export function zoneStepProps(step: PageStep | null, contentId: string | undefined): ZoneStepProps {
  if (!step) return {}
  const state = contentId === undefined ? undefined : step.state.get(contentId)
  const shown = zoneStepState(state)
  const durationMs = contentId === undefined ? 0 : (step.timing?.get(contentId) ?? 0)
  return {
    'data-step-state': shown,
    ...(shown === 'hidden' ? { inert: true, 'aria-hidden': true } : {}),
    style: {
      '--slaids-step-opacity': String(state?.opacity ?? 1),
      '--slaids-step-ms': `${Math.max(0, durationMs)}ms`,
    } as CSSProperties,
  }
}
