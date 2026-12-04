/**
 * Effektfanens bakgrunnseffekter (§ 14.4, § 15.6 D): opasitet, uskarphet og
 * lysstyrke for kortene, korttitlene, tittelpillene og aksentformateringen.
 *
 * Først står fellesverdiene, én per egenskap. Så kommer de fire gruppene, der
 * hver egenskap har sin egen koblingsknapp: koblet følger den fellesverdien (og
 * kontrollen er avslått), frikoblet står den fast. Å endre en fellesverdi
 * endrer bare det som er koblet; frikoblede verdier og kort med egne valg i
 * egenskapspanelet står fast. Alt er én modell i domenet
 * (`domain/surfaceEffect.ts`) – her finnes ingen egne regler for arv.
 *
 * Hver av de fem er en egen, smal gruppe, så de står side om side på stor
 * skjerm (fanen ruller sidelengs ved behov) og under hverandre, sammenleggbare,
 * i en kompakt flate. Fellesverdiene tilbakestilles til nøytrale; en gruppe
 * tilbakestilles ved å kobles helt til fellesverdiene igjen.
 */

import { setTheme } from '../../../../domain/commands'
import { HUMAN_EDIT } from '../../../../domain/commands/manualLayout'
import { ok } from '../../../../domain/result'
import {
  linkedSurfaceProperties,
  NEUTRAL_SURFACE_EFFECT,
  THEME_SURFACE_GROUPS,
  themeGroupEffect,
  withSharedSurfaceValue,
  withThemeSurfaceValue,
  type ThemeSurfaceEffects,
  type ThemeSurfaceGroup,
} from '../../../../domain/surfaceEffect'
import type { Presentation } from '../../../../domain/types'
import {
  SURFACE_LEGENDS,
  SurfaceEffectControls,
  type SurfaceEffectCommand,
} from '../../../components/surface/SurfaceEffectControls'
import { ThemeGroup } from '../ThemeGroup'
import { sameValue } from '../themeChange'
import { useEditorStore } from '../../../../state/store'
import type { ThemeTabProps } from '../themeTabs'

/** Temaet med nye effekter, eller uendret når ingenting endres (ingen tomme angresteg). */
function withEffects(presentation: Presentation, next: ThemeSurfaceEffects) {
  return next === presentation.theme.cardEffects ? ok(presentation) : setTheme(presentation, { cardEffects: next }, HUMAN_EDIT)
}

const sharedCommand: SurfaceEffectCommand = (presentation, property, value) =>
  value === null
    ? ok(presentation)
    : withEffects(presentation, withSharedSurfaceValue(presentation.theme.cardEffects, property, value))

const groupCommand =
  (group: ThemeSurfaceGroup): SurfaceEffectCommand =>
  (presentation, property, value) =>
    withEffects(presentation, withThemeSurfaceValue(presentation.theme.cardEffects, group, property, value))

/** Én gruppe koblet helt til fellesverdiene igjen, som ett angresteg. */
function relinkAll(group: ThemeSurfaceGroup) {
  return () =>
    void useEditorStore
      .getState()
      .run(`theme-${group}-effect-reset`, (presentation) =>
        withEffects(presentation, { ...presentation.theme.cardEffects, [group]: {} }),
      )
}

/** Fellesverdiene tilbake til nøytrale, som ett angresteg; koblede grupper følger med. */
function resetShared() {
  void useEditorStore
    .getState()
    .run('theme-shared-effect-reset', (presentation) =>
      withEffects(presentation, { ...presentation.theme.cardEffects, shared: { ...NEUTRAL_SURFACE_EFFECT } }),
    )
}

export function SurfaceEffectsGroup({ presentation, shown }: ThemeTabProps) {
  const effects = shown.theme.cardEffects
  const saved = presentation.theme.cardEffects
  return (
    <>
      <ThemeGroup
        id="effects-shared"
        title="Felles bakgrunnseffekter"
        onReset={resetShared}
        resetDisabled={sameValue(saved.shared, NEUTRAL_SURFACE_EFFECT)}
        resetLabel="Sett fellesverdiene for bakgrunnseffekter tilbake til ingen effekt"
        hint="Fellesverdier. Koblede verdier i gruppene følger dem; kort med egne valg beholder sine. Flater oppå hverandre forsterker effekten."
      >
        <SurfaceEffectControls
          legend="Fellesverdier"
          showLegend={false}
          value={effects.shared}
          command={sharedCommand}
          target="theme/shared"
          historyLabel="theme-shared-effect"
          testId="theme-shared-effect"
        />
      </ThemeGroup>
      {THEME_SURFACE_GROUPS.map((group) => (
        <ThemeGroup
          key={group}
          id={`effects-${group}`}
          title={SURFACE_LEGENDS[group]}
          onReset={relinkAll(group)}
          resetDisabled={Object.keys(saved[group]).length === 0}
          resetLabel={`Koble alle verdier for ${SURFACE_LEGENDS[group].toLowerCase()} til fellesverdiene`}
        >
          <SurfaceEffectControls
            legend={SURFACE_LEGENDS[group]}
            showLegend={false}
            value={themeGroupEffect(effects, group)}
            command={groupCommand(group)}
            link={{
              linked: linkedSurfaceProperties(effects, group),
              source: 'fellesverdien',
              effectOf: (current) => themeGroupEffect(current.theme.cardEffects, group),
            }}
            target={`theme/${group}`}
            historyLabel={`theme-${group}-effect`}
            testId={`theme-${group}-effect`}
          />
        </ThemeGroup>
      ))}
    </>
  )
}
