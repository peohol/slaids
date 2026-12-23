/**
 * Sidene i presentasjonen, og overgangen mellom dem (IMPLEMENTATION_PLAN.md
 * § 24.1 B).
 *
 * Avspilleren eier hvor i dekket publikum er (`presentationCursor.ts`) og
 * hvordan en side tegnes (`renderPlayerPage`); denne komponenten eier bare hva
 * som står på scenen mens siden byttes. Den levende siden står alltid først og
 * med samme nøkkel, slik den gjorde før overganger fantes: et sidebytte uten
 * overgang er nøyaktig det samme som før, og fremdriftsindikatoren beholder sin
 * egen glidning fordi siden den henger i, aldri byttes ut.
 *
 * En overgang legger noe *over* den levende siden, aldri noe på den:
 *
 * - **Krysstoning:** en kopi av siden som forlates, tegnes over den nye og
 *   tones ut. Den nye står under med full dekkevne hele tiden, så bildet
 *   aldri blir mørkere midt i.
 * - **Ton via svart:** et slør i presentasjonsflatens egen nøytrale farge
 *   tones inn over kopien. Midtveis forsvinner kopien under sløret, og sløret
 *   tones ut over den nye siden. Ingen lys flate vises mellom sidene.
 *
 * Den levende siden får altså verken opasitet eller filter, og en
 * gjennomsiktig kortflate på den ser sin egen bakgrunn under hele overgangen
 * (`surfaceLayers.tsx`). Kopien er sidens tegning alene, i nøkkelbildet den
 * ble forlatt i (`renderPlayerPage(…, 'leaving')`): inert, uten miniappflate og
 * uten animasjon, og en side med video får aldri en animert overgang
 * (`playedTransition`) – så det finnes aldri to spillere eller miniapper.
 *
 * Bare en ny navigasjon til en naboside starter en overgang. Et sidebytte fordi
 * dekket endret seg under visningen, et hopp, redusert bevegelse, en kjørende
 * miniapp og et nytt bytte midt i en overgang er momentane. En overgang
 * avsluttes av en tidtaker med sin egen varighet, ikke av en
 * animasjonshendelse som kanskje aldri kommer (en skjult fane), så ingen
 * overgang kan bli stående, og markøren venter aldri på den.
 */

import { Fragment, useLayoutEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type { DeckPage } from '../../domain/pages'
import { NO_TRANSITION, type PlayedTransition } from '../../domain/transitions'
import { isInteractiveRuntimeActive } from '../../state/interactiveRuntime'
import type { CursorMotion } from './presentationCursor'

type AnimatedKind = Exclude<PlayedTransition['kind'], 'none'>

/** Det scenen sist viste: siden, nøkkelbildet den stod i, og navigasjonen som førte dit. */
interface Shown {
  page: DeckPage | undefined
  step: number
  motion: CursorMotion
}

/** En overgang som spilles: siden som forlates, i nøkkelbildet den ble forlatt i, og hvordan. */
interface TransitionRun {
  motion: CursorMotion
  from: { page: DeckPage; step: number }
  transition: { kind: AnimatedKind; durationMs: number }
}

export type PageRole = 'current' | 'leaving'

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

export interface PageTransitionStageProps {
  /** Siden som vises nå, og nøkkelbildet den står i. */
  page: DeckPage | undefined
  step: number
  /** Siste navigasjon: det samme objektet til neste. */
  motion: CursorMotion
  /** Tegn en side, med beholderen og rollen sin (`renderPlayerPage`). */
  renderPage: (page: DeckPage, step: number, role: PageRole) => ReactNode
  /** Overgangen dekket ber om fra side `from` til side `to` (`playedTransition`). */
  transitionBetween: (from: number, to: number) => PlayedTransition
  /** Meldes når en overgang begynner og slutter, også når den avbrytes. */
  onTransitionChange?: (kind: AnimatedKind | null) => void
  /**
   * Meldes når sidebyttet `motion` står: når overgangen er ferdig eller
   * avbrutt, og med en gang når den aldri ble spilt. Først da begynner
   * ventetiden før et automatisk nøkkelbilde (§ 24.2 G) eller en automatisk
   * side (§ 24.3). `skippedMs` er tiden en overgang utelatt på grunn av
   * redusert bevegelse ville tatt, så rytmen kan bestå.
   */
  onPageSettled?: (motion: CursorMotion, skippedMs: number) => void
}

export function PageTransitionStage({
  page,
  step,
  motion,
  renderPage,
  transitionBetween,
  onTransitionChange,
  onPageSettled,
}: PageTransitionStageProps) {
  const [shown, setShown] = useState<Shown>({ page, step, motion })
  const [run, setRun] = useState<TransitionRun | null>(null)
  const [skippedMs, setSkippedMs] = useState(0)

  /*
   * Sidebyttet oppdages mens det tegnes, ikke i en effekt etterpå: den nye
   * siden og kopien av den gamle kommer på skjermen i samme bilde, så det
   * aldri vises ett bilde av den nye siden alene før overgangen begynner.
   */
  if (shown.motion !== motion || shown.page !== page || shown.step !== step) {
    if (shown.motion !== motion || shown.page?.id !== page?.id) {
      const leaving = shown.page
      const asked =
        shown.motion !== motion &&
        motion.kind === 'page' &&
        motion.adjacent &&
        // Et nytt bytte midt i en overgang avbryter den; målet vises med en gang.
        run === null &&
        leaving !== undefined &&
        page !== undefined &&
        !isInteractiveRuntimeActive()
          ? transitionBetween(motion.from, motion.to)
          : NO_TRANSITION
      const reduced = prefersReducedMotion()
      setSkippedMs(reduced && asked.kind !== 'none' ? asked.durationMs : 0)
      setRun(
        reduced || asked.kind === 'none' || leaving === undefined
          ? null
          : { motion, from: { page: leaving, step: shown.step }, transition: asked },
      )
    }
    setShown({ page, step, motion })
  }

  /*
   * Meldingen går før bildet tegnes: `data-transition` og `data-animating` står
   * på visningen i det samme bildet som kopien, ikke ett bilde etter.
   */
  useLayoutEffect(() => {
    if (!run) return
    onTransitionChange?.(run.transition.kind)
    const timer = window.setTimeout(
      () => setRun((current) => (current === run ? null : current)),
      run.transition.durationMs,
    )
    return () => {
      window.clearTimeout(timer)
      onTransitionChange?.(null)
    }
  }, [run, onTransitionChange])

  // En overgang som spilles, hører alltid til siste navigasjon (over), så uten en står siden.
  useLayoutEffect(() => {
    if (!run && motion.kind === 'page') onPageSettled?.(motion, skippedMs)
  }, [run, motion, skippedMs, onPageSettled])

  // Samme side i samme nøkkelbilde tegnes ikke på nytt når bare avspillingen skifter fase.
  const current = useMemo(() => page && renderPage(page, step, 'current'), [page, step, renderPage])
  const style = run ? ({ '--present-transition-ms': `${run.transition.durationMs}ms` } as CSSProperties) : undefined

  return (
    <div className="present__pages" data-transition={run?.transition.kind} style={style}>
      <Fragment key="current">{current}</Fragment>
      {run && (
        // Nøkkelen er overgangens egen: et nytt bytte er en ny kopi.
        <Fragment key={`leaving:${run.from.page.id}:${run.from.step}`}>
          {renderPage(run.from.page, run.from.step, 'leaving')}
        </Fragment>
      )}
      {run?.transition.kind === 'fade-through' && (
        <div className="present__veil" data-testid="present-veil" aria-hidden="true" />
      )}
    </div>
  )
}
