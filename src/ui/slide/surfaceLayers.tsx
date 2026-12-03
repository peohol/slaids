/**
 * Kortflatens bakgrunn: fyllet, og eventuelt gjennomsiktighet,
 * bakgrunnsuskarphet og bakgrunnslysstyrke (§ 14.3).
 *
 * En heldekkende flate tegnes nøyaktig som før, med fyllet som flatens egen
 * bakgrunn. En gjennomsiktig flate får i stedet to lag bak innholdet sitt:
 * nederst et filterlag som gjør det bak flaten uskarpt og lysere eller mørkere
 * (`backdrop-filter: blur() brightness()`), over det fyllet med flatens
 * dekkevne. Innholdet ligger over begge og
 * påvirkes ikke – det er verken inni filteret eller under opasiteten.
 *
 * Lagene er flatens egne barn, ikke en innpakning rundt den. Ingen forfader
 * får filter, opasitet eller maske, så hver flate ser slidens bakgrunn direkte,
 * uansett hvor dypt i sonetreet den står: sonene tegnes som søsken
 * (`SlideView`), og delingsnoder tegner ingenting.
 *
 * Uskarpheten er i slidens koordinater. Sliden selv skaleres med en transform
 * på skjermen, og filteret skaleres med den. En sone som er tegnet forminsket
 * (`ZoneFitBox`), deler radiusen på sin egen skala (`--slaids-zone-scale`), så
 * et forminsket kort ikke blir mindre uskarpt enn naboen.
 */

import type { CSSProperties, ReactNode } from 'react'
import { CARD_RADIUS } from '../../domain/constants'
import { fillCss, type Fill } from '../../domain/fill'
import { backdropFilterCss, surfaceLayers, type SurfaceEffect, type SurfaceLayerPlan } from '../../domain/surfaceEffect'
import type { TextAlign } from '../../domain/types'

/**
 * Hvor en fanes to «kiler» står (se `tabShape`), i fanens egne koordinater:
 * venstre kant av kvadratet rundt innholdets venstre og høyre øvre hjørne.
 *
 * `--w` er kortets bredde, `--r` hjørneradiusen og `--m` fanens marg mot
 * kortkanten. En prosent i `mask-position` er av fanens bredde minus
 * kvadratets (`--r`), så fanens bredde er `100% + --r`.
 */
const TAB_CORNERS = {
  left: ['calc(-1 * var(--m))', 'calc(var(--w) - var(--r) - var(--m))'],
  right: ['calc(100% + var(--r) + var(--m) - var(--w))', 'calc(100% + var(--m))'],
  center: ['calc((100% + var(--r) - var(--w)) / 2)', 'calc((var(--w) + 100% - var(--r)) / 2)'],
} as const satisfies Record<TextAlign, readonly [string, string]>

/**
 * En fane går én hjørneradius ned bak kortets innhold (`titledCardStyles`).
 * Er fanen eller innholdet gjennomsiktig, ville den delen ha vist seg som en
 * stripe: fanens farge gjennom innholdet, eller dobbelt fyll og dobbelt
 * uskarphet. En fane med lag slutter derfor ved innholdets overkant
 * (`tabLayeredStyle`), og lagene dekker bare det av fanen innholdets avrundede
 * flate ikke dekker: alt over innholdets overkant, og de små kilene utenfor
 * innholdets øvre hjørner der fanen går helt ut mot kortkanten.
 */
export interface TabShape {
  align: TextAlign
  /** Fanens marg mot kortkanten (`cardTitleInset / 2`). */
  margin: number
}

export interface SurfaceBackground {
  /** Flatens egen stil: fyllet når den er heldekkende, ellers ingenting. */
  style: CSSProperties
  /** Lagene bak innholdet, som første barn av flaten. `null` når den er heldekkende. */
  layers: ReactNode
  /** Om flaten tegnes med lag (`surface--layered`). */
  layered: boolean
}

/** Lagene til en heldekkende flate som likevel tegnes med lag: fullt fyll, intet filter. */
const OPAQUE_LAYERS: SurfaceLayerPlan = Object.freeze({ fillOpacity: 1, blur: 0, brightness: 1, filtered: false })

/**
 * Filterlagets egenskaper: `backdrop-filter` med uskarpheten og lysstyrken i
 * fast rekkefølge (`backdropFilterCss`), og en utgave uten uskarphet for
 * miniatyrer som ikke tegner den (`[data-surface-blur='off']`). Uskarpheten er
 * i slidens koordinater, også i en sone tegnet forminsket (`ZoneFitBox`).
 */
export function surfaceFilterStyle(plan: SurfaceLayerPlan): CSSProperties {
  return {
    '--surface-backdrop': backdropFilterCss(plan, `calc(${plan.blur}px / var(--slaids-zone-scale, 1))`),
    '--surface-backdrop-sharp': backdropFilterCss({ ...plan, blur: 0 }),
  } as CSSProperties
}

/**
 * Bakgrunnen til en kortflate med fyllet `fill` og effekten `effect`.
 *
 * `shadow` er flatens skygge. Den blir på flaten, utenfor dens kant, så den
 * aldri ligger under en gjennomsiktig flate.
 *
 * `layered` tegner også en heldekkende flate med lag (fullt fyll, intet
 * filter). Det trengs for en heldekkende fane over gjennomsiktig innhold:
 * fanen må da slutte ved innholdets overkant, og kilene tegnes av fyllaget.
 */
export function surfaceBackground(
  fill: Fill,
  effect: SurfaceEffect,
  options: { shadow?: string; tab?: TabShape; layered?: boolean } = {},
): SurfaceBackground {
  const { shadow, tab, layered } = options
  const plan = surfaceLayers(effect) ?? (layered ? OPAQUE_LAYERS : null)
  if (!plan) return { style: { background: fillCss(fill), boxShadow: shadow }, layers: null, layered: false }
  const shape: CSSProperties | undefined = tab
    ? ({
        '--r': `${CARD_RADIUS}px`,
        '--m': `${tab.margin}px`,
        // Kortets bredde (`ZoneFitBox`); uten den (offscreen måling) ligger kilene utenfor fanen.
        '--w': 'var(--slaids-zone-width, 100000px)',
        '--tab-left': TAB_CORNERS[tab.align][0],
        '--tab-right': TAB_CORNERS[tab.align][1],
      } as CSSProperties)
    : undefined
  const layerClass = tab ? 'surface-layer surface-layer--tab' : 'surface-layer'
  return {
    style: { background: 'transparent', boxShadow: shadow, ...shape },
    layered: true,
    layers: (
      <>
        {plan.filtered && (
          <span className={`${layerClass} surface-layer--filter`} aria-hidden="true" style={surfaceFilterStyle(plan)} />
        )}
        {plan.fillOpacity > 0 && (
          <span
            className={`${layerClass} surface-layer--fill`}
            aria-hidden="true"
            style={{ background: fillCss(fill), opacity: plan.fillOpacity }}
          />
        )}
      </>
    ),
  }
}

/**
 * En gjennomsiktig fanes egen boks: den slutter ved innholdets overkant i
 * stedet for å gå én hjørneradius ned bak det. Det synlige av fanen, tittelens
 * plass og høyde er de samme; lagene (`.surface-layer--tab`) går ned til
 * kilene. Fanens skygge faller da på sliden under innholdet, som den ville
 * gjort bak et gjennomsiktig kort, i stedet for å tegne fanens underkant der.
 */
export function tabLayeredStyle(headerHeight: number, padding: number): CSSProperties {
  return { height: headerHeight, padding: `0 ${padding}px`, marginBottom: 0 }
}
