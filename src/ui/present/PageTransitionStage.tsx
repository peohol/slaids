/**
 * Sidene i presentasjonen, og overgangen mellom dem (IMPLEMENTATION_PLAN.md,
 * overganger mellom slides).
 *
 * Avspilleren eier hvor i dekket publikum er; denne komponenten eier bare hva
 * som tegnes mens den siden byttes. Den levende siden står alltid i det samme
 * laget (`data-role="current"`, eller `"entering"` mens en overgang spilles),
 * slik den gjorde før overganger fantes: et sidebytte uten overgang er nøyaktig
 * det samme som før, og fremdriftsindikatoren beholder sin egen glidning fordi
 * siden den henger i, aldri byttes ut.
 *
 * En overgang legger noe *over* den levende siden, aldri noe på den:
 *
 * - **Krysstoning:** en kopi av siden som forlates, tegnes over den nye og
 *   tones ut. Den nye står under med full dekkevne hele tiden.
 * - **Ton via svart:** kopien står over den nye mens et svart slør – samme
 *   nøytrale flate som rundt sliden – tones inn over den. Midtveis forsvinner
 *   kopien under sløret, og sløret tones ut over den nye siden. Ingen lys flate
 *   vises mellom sidene.
 *
 * Den levende siden får altså verken opasitet eller filter. En gjennomsiktig
 * kortflate ser derfor sin egen bakgrunn under hele overgangen, slik
 * `surfaceLayers.tsx` forutsetter. Kopien er inert og skjult for skjermlesere:
 * den kan ikke trykkes på, og den har ingen avspillingskapabilitet å bruke,
 * fordi en side med video aldri får en animert overgang (`playedTransition`).
 *
 * Tilstanden er avspillerens alene. Indeksen venter aldri på en overgang: et
 * nytt sidebytte mens en overgang spilles, avbryter den, og målet vises med en
 * gang. En overgang avsluttes av en tidtaker med overgangens egen varighet, ikke
 * av en animasjonshendelse som kanskje aldri kommer (en skjult fane), så ingen
 * overgang kan bli stående.
 */

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { DeckPage } from '../../domain/pages'
import { NO_TRANSITION, type PlayedTransition } from '../../domain/transitions'
import { isInteractiveRuntimeActive } from '../../state/interactiveRuntime'

/** Det en side tegnes med: siden og trinnet den står på (0 = utgangstilstanden). */
interface ShownPage {
  page: DeckPage
  step: number
  index: number
}

/** En overgang som spilles: siden som forlates, og hvordan. */
interface TransitionRun {
  id: number
  from: ShownPage
  transition: Exclude<PlayedTransition, { kind: 'none' }>
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

export interface PageTransitionStageProps {
  page: DeckPage
  /** Sidens plass i dekket; retningen leses av den. */
  index: number
  /** Trinnet siden står på. En side som forlates, beholder sitt. */
  step: number
  renderPage: (page: DeckPage, step: number) => ReactNode
  /** Overgangen som spilles fra én side til en annen, etter dekkets innstillinger. */
  transitionBetween: (fromIndex: number, toIndex: number) => PlayedTransition
}

export function PageTransitionStage({ page, index, step, renderPage, transitionBetween }: PageTransitionStageProps) {
  const [shown, setShown] = useState<ShownPage>({ page, step, index })
  const [run, setRun] = useState<TransitionRun | null>(null)

  /*
   * Sidebyttet oppdages mens det tegnes, ikke i en effekt etterpå: den nye
   * siden og kopien av den gamle kommer på skjermen i samme bilde, så det
   * aldri vises ett bilde av den nye siden alene før overgangen begynner.
   */
  if (shown.page.id !== page.id) {
    const played =
      // Et nytt bytte midt i en overgang avbryter den; målet vises med en gang.
      run !== null || prefersReducedMotion() || isInteractiveRuntimeActive()
        ? NO_TRANSITION
        : transitionBetween(shown.index, index)
    setRun(played.kind === 'none' ? null : { id: (run?.id ?? 0) + 1, from: shown, transition: played })
    setShown({ page, step, index })
  } else if (shown.page !== page || shown.step !== step || shown.index !== index) {
    setShown({ page, step, index })
  }

  useEffect(() => {
    if (!run) return
    const timer = window.setTimeout(
      () => setRun((current) => (current?.id === run.id ? null : current)),
      run.transition.durationMs,
    )
    return () => window.clearTimeout(timer)
  }, [run])

  const style = run ? ({ '--present-transition-ms': `${run.transition.durationMs}ms` } as CSSProperties) : undefined

  return (
    <div
      className="present__pages"
      data-testid="present-pages"
      data-transition={run?.transition.kind}
      data-animating={run ? '' : undefined}
      style={style}
    >
      <div className="present__page" data-role={run ? 'entering' : 'current'}>
        {renderPage(page, step)}
      </div>
      {run && (
        <div
          // Nøkkelen er overgangens egen: et nytt bytte er en ny kopi.
          key={`leaving:${run.id}`}
          className={`present__page present__page--leaving present__page--${run.transition.kind}`}
          data-role="leaving"
          data-page-id={run.from.page.id}
          aria-hidden="true"
          inert
        >
          {renderPage(run.from.page, run.from.step)}
        </div>
      )}
      {run?.transition.kind === 'fade-through' && (
        <div key={`veil:${run.id}`} className="present__veil" data-testid="present-veil" aria-hidden="true" />
      )}
    </div>
  )
}
