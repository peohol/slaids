/**
 * Sidene i presentasjonen, og overgangen mellom dem (IMPLEMENTATION_PLAN.md
 * § 24.1 B).
 *
 * Avspilleren eier hvor i dekket publikum er (`presentationCursor.ts`) og
 * hvordan en side tegnes (`renderPlayerPage`); denne komponenten eier bare hva
 * som står på scenen mens siden byttes. Den levende siden står alltid først. Et
 * sidebytte uten overgang skjer i det samme laget, så fremdriftsindikatoren
 * glir fordi siden den henger i, ikke byttes ut.
 *
 * En overgang legger noe *over* den levende siden, aldri noe på den:
 *
 * - **Krysstoning:** siden som forlates, ligger over den nye og tones ut. Den
 *   nye står under med full dekkevne hele tiden, så bildet aldri blir mørkere
 *   midt i.
 * - **Ton via svart:** et slør i presentasjonsflatens egen nøytrale farge
 *   tones inn over siden som forlates. Midtveis forsvinner den under sløret, og
 *   sløret tones ut over den nye siden. Ingen lys flate vises mellom sidene.
 *
 * Siden som forlates, er *laget publikum allerede ser på*, ikke en ny tegning av
 * den: det beholder nøkkelen sin, og den nye siden får et nytt lag under. En ny
 * tegning måtte ha hentet og dekodet bildene sine på nytt, og siden ville
 * blinket uten bilder før toningen begynte. Den nye siden har av samme grunn
 * ikke bildene sine klare med en gang, så toningen begynner først når de er det
 * (`whenPicturesReady`). Så lenge står siden som forlates urørt.
 *
 * Den levende siden får altså verken opasitet eller filter, og en
 * gjennomsiktig kortflate på den ser sin egen bakgrunn under hele overgangen
 * (`surfaceLayers.tsx`). Siden som forlates, står stille i nøkkelbildet den ble
 * forlatt i (`renderPlayerPage(…, 'leaving')`): inert, uten å kunne starte en
 * miniapp og uten animasjon, og en side med video får aldri en animert overgang
 * (`playedTransition`) – så det finnes aldri to spillere eller miniapper.
 *
 * Bare en ny navigasjon til en naboside starter en overgang. Et sidebytte fordi
 * dekket endret seg under visningen, et hopp, redusert bevegelse, en kjørende
 * miniapp og et nytt bytte midt i en overgang er momentane. En overgang
 * avsluttes av en tidtaker med sin egen varighet, ikke av en
 * animasjonshendelse som kanskje aldri kommer (en skjult fane), så ingen
 * overgang kan bli stående, og markøren venter aldri på den.
 */

import { Fragment, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { DeckPage } from '../../domain/pages'
import { NO_TRANSITION, type PlayedTransition } from '../../domain/transitions'
import { isInteractiveRuntimeActive } from '../../state/interactiveRuntime'
import { useSlideRender } from '../slide/SlideRenderContext'
import { whenPicturesReady } from './picturesReady'
import type { CursorMotion } from './presentationCursor'

/**
 * Så lenge venter en toning høyst på bildene til den nye siden. Dekoding av et
 * stort foto tar brøkdelen av dette; et bilde som fortsatt lastes over nettet,
 * skal ikke holde foredragsholderen igjen.
 */
const PICTURES_WAIT_MS = 400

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
  /** Laget den levende siden står i. En overgang gir den nye siden det neste, og den forlatte beholder sitt. */
  const [layer, setLayer] = useState(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const { progress } = useSlideRender()
  const [skippedMs, setSkippedMs] = useState(0)

  /*
   * Sidebyttet oppdages mens det tegnes, ikke i en effekt etterpå: den nye
   * siden kommer på skjermen i samme bilde som den gamle legges over, så det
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
      if (reduced || asked.kind === 'none' || leaving === undefined) {
        setRun(null)
      } else {
        setRun({ motion, from: { page: leaving, step: shown.step }, transition: asked })
        setLayer(layer + 1)
      }
    }
    setShown({ page, step, motion })
  }

  /*
   * Meldingen går før bildet tegnes: `data-transition` og `data-animating` står
   * på visningen i det samme bildet som overgangen, ikke ett bilde etter.
   *
   * Toningen begynner når `data-waiting` er borte. Uten bilder på den nye siden
   * er det med en gang.
   */
  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!run || !stage) return
    onTransitionChange?.(run.transition.kind)
    const [entering, leaving] = stage.children
    const { durationMs } = run.transition
    let timer: number | undefined
    let ended = false
    const endAfter = (ms: number) => {
      window.clearTimeout(timer)
      if (!ended) timer = window.setTimeout(() => setRun((current) => (current === run ? null : current)), ms)
    }
    stage.dataset.waiting = ''
    const stopWaiting = whenPicturesReady(entering, PICTURES_WAIT_MS, () => {
      delete stage.dataset.waiting
      // Nettleseren begynner toningen først når den har tegnet den nye siden, og
      // varigheten regnes derfra. Begynner den aldri (en skjult fane), avsluttes
      // overgangen likevel.
      const fade = leaving?.getAnimations?.()[0]
      endAfter(fade ? durationMs + PICTURES_WAIT_MS : durationMs)
      void fade?.ready.then(
        () => endAfter(durationMs),
        () => undefined, // Avbrutt av et nytt sidebytte.
      )
    })
    return () => {
      ended = true
      stopWaiting()
      window.clearTimeout(timer)
      delete stage.dataset.waiting
      onTransitionChange?.(null)
    }
  }, [run, onTransitionChange])

  // En overgang som spilles, hører alltid til siste navigasjon (over), så uten en står siden.
  useLayoutEffect(() => {
    if (!run && motion.kind === 'page') onPageSettled?.(motion, skippedMs)
  }, [run, motion, skippedMs, onPageSettled])

  // Samme side i samme nøkkelbilde tegnes ikke på nytt når bare avspillingen skifter fase.
  const current = useMemo(() => page && renderPage(page, step, 'current'), [page, step, renderPage])
  const progressFrom = run ? progress.get(run.from.page.id) : undefined
  const style = run
    ? ({
        '--present-transition-ms': `${run.transition.durationMs}ms`,
        // Indikatoren på den nye siden glir fra der den forlatte sto (`slide.css`).
        '--slide-progress-from': progressFrom === undefined ? undefined : `${progressFrom * 100}%`,
      } as CSSProperties)
    : undefined

  return (
    <div className="present__pages" data-transition={run?.transition.kind} style={style} ref={stageRef}>
      <Fragment key={layer}>{current}</Fragment>
      {run && <Fragment key={layer - 1}>{renderPage(run.from.page, run.from.step, 'leaving')}</Fragment>}
      {run?.transition.kind === 'fade-through' && (
        <div className="present__veil" data-testid="present-veil" aria-hidden="true" />
      )}
    </div>
  )
}
