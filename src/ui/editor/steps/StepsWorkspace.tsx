/**
 * Arbeidsflaten «Presentasjonstrinn» (§ 24.1 I): det bunnflaten viser når
 * personen har valgt presentasjonstrinn i stedet for temaet.
 *
 * - Overgangen inn til siden (`TransitionGroup`, eid av overgangsarbeidet)
 *   står først, for alle sidetyper.
 * - På en ordinær innholdsslide følger trinnlisten – «Utgangstilstand» og
 *   trinn 1…N med automatiske beskrivelser – og det valgte trinnets innhold:
 *   handlinger, mål, varighet og nedtoning, eller utgangstilstanden per
 *   element.
 * - Scenen over viser tilstanden på valgt rad (`StepsStage`), og der markeres
 *   målene. Alt som endrer dokumentet, går gjennom domenekommandoene med ett
 *   angresteg per endring.
 *
 * Andre sider (inndelinger, miniapper, videoer og avledede sider) og slides
 * med nøkkelbilder (§ 24.2) har ingen trinn; flaten sier hvorfor.
 */

import { useEffect, useRef, type KeyboardEvent } from 'react'
import {
  deletePresentationStep,
  duplicatePresentationStep,
  insertPresentationStep,
  movePresentationStep,
} from '../../../domain/commands'
import { newStepId } from '../../../domain/ids'
import { MAX_PRESENTATION_STEPS, describeStep, stepCount, stepStateAt, stepWarnings } from '../../../domain/presentationSteps'
import type { ContentSlide, Presentation } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'
import { notify } from '../../../state/toast'
import { Icon } from '../../components/Icon'
import { ThemeGroup } from '../theme/ThemeGroup'
import { useThemeWorkspace } from '../theme/themeWorkspaceStore'
import { TransitionGroup } from '../TransitionGroup'
import { InitialStateEditor } from './InitialStateEditor'
import { StepEditor } from './StepEditor'
import { actionOf } from './stepActions'
import { STEPS_PLAY_ATTRIBUTE, useStepsWorkspace } from './stepsWorkspaceStore'

export interface StepsWorkspaceProps {
  presentation: Presentation
  /** Scenen viser en avledet side (referanser, QR): den har verken trinn eller egen overgang. */
  derivedPage: boolean
}

export function StepsWorkspace({ presentation, derivedPage }: StepsWorkspaceProps) {
  const slideId = useEditorStore((state) => state.currentSlideId)
  const slide = slideId ? (presentation.slides.find((candidate) => candidate.id === slideId) ?? null) : null
  const forSlide = useStepsWorkspace((state) => state.forSlide)

  useEffect(() => {
    forSlide(derivedPage ? null : slideId)
  }, [forSlide, slideId, derivedPage])

  if (derivedPage || !slide) {
    return (
      <div className="steps-workspace" data-testid="steps-workspace" data-kind="derived">
        <p className="hint steps-workspace__why">
          Denne siden lages automatisk av Slaids. Den har ingen presentasjonstrinn og ingen egen overgang; den
          arver overgangen fra inndelingen den hører til og fra presentasjonen.
        </p>
      </div>
    )
  }

  if (slide.kind !== 'content') {
    return (
      <div className="steps-workspace theme-workspace__groups" data-testid="steps-workspace" data-kind={slide.kind}>
        <TransitionGroup slideId={slide.id} />
        <ThemeGroup id="steps-none" title="Presentasjonstrinn">
          <p className="hint steps-workspace__why">{NO_STEPS_WHY[slide.kind]}</p>
        </ThemeGroup>
      </div>
    )
  }

  if (slide.keyframes) {
    return (
      <div className="steps-workspace theme-workspace__groups" data-testid="steps-workspace" data-kind="keyframes">
        <TransitionGroup slideId={slide.id} />
        <ThemeGroup id="steps-none" title="Presentasjonstrinn">
          <p className="hint steps-workspace__why">
            Denne sliden har nøkkelbilder i stedet for presentasjonstrinn. De vises når du presenterer.
          </p>
        </ThemeGroup>
      </div>
    )
  }

  return (
    <div className="steps-workspace theme-workspace__groups" data-testid="steps-workspace" data-kind="content">
      <TransitionGroup slideId={slide.id} />
      <StepList slide={slide} />
      <StepDetail slide={slide} />
    </div>
  )
}

const NO_STEPS_WHY: Record<'section' | 'interactive' | 'video', string> = {
  section:
    'Inndelinger og forsiden vises i ett trinn. Presentasjonstrinn finnes på vanlige innholdsslides, der kort og bilder kan avdekkes og fremheves ett for ett.',
  interactive:
    'En miniapp styrer selv hva som skjer når den kjører, så den har ingen presentasjonstrinn. Overgangen inn til siden kan likevel velges.',
  video:
    'En videoslide er én video og har ingen presentasjonstrinn. Overgangen inn til siden blir momentan når en video er med, så det aldri spilles to videoer samtidig.',
}

/** Verktøyene i flatens hode når presentasjonstrinnene vises: avspilling og publikumsvisning. */
export function StepsWorkspaceTools({ derivedPage = false }: { derivedPage?: boolean }) {
  const slide = useEditorStore((state) => state.currentContentSlide())
  const playing = useStepsWorkspace((state) => state.playing)
  const setPlaying = useStepsWorkspace((state) => state.setPlaying)
  const selectRow = useStepsWorkspace((state) => state.selectRow)
  const audience = useStepsWorkspace((state) => state.audience)
  const setAudience = useStepsWorkspace((state) => state.setAudience)
  const expand = useThemeWorkspace((state) => state.expand)
  const count = slide ? stepCount(slide) : 0
  // En avledet side og en slide med nøkkelbilder har ingen trinn å spille av.
  if (!slide || slide.keyframes || derivedPage) return null

  return (
    <>
      <button
        type="button"
        className={audience ? 'btn btn--sm btn--active theme-workspace__tool' : 'btn btn--sm theme-workspace__tool'}
        aria-pressed={audience}
        disabled={count === 0}
        title={
          audience
            ? 'Scenen viser bare det publikum ser. Trykk for å se skjulte elementer som omriss.'
            : 'Vis bare det publikum ser, uten omriss av skjulte elementer'
        }
        data-testid="steps-audience"
        onClick={() => {
          expand()
          setAudience(!audience)
        }}
      >
        <Icon name="eye" size={14} />
        <span className="theme-workspace__tool-label">Som publikum</span>
      </button>
      <button
        type="button"
        className={playing ? 'btn btn--sm btn--active theme-workspace__tool' : 'btn btn--sm btn--primary theme-workspace__tool'}
        aria-pressed={playing}
        disabled={count === 0}
        title={
          count === 0
            ? 'Sliden har ingen presentasjonstrinn ennå'
            : playing
              ? 'Stopp avspillingen (Escape)'
              : 'Spill av trinnene på scenen. Bla med piltastene, mellomrom eller knappene på scenen.'
        }
        data-testid="steps-play"
        {...{ [STEPS_PLAY_ATTRIBUTE]: '' }}
        onClick={() => {
          expand()
          if (!playing) selectRow(0)
          setPlaying(!playing)
        }}
      >
        <Icon name={playing ? 'close' : 'play'} size={14} />
        <span className="theme-workspace__tool-label">{playing ? 'Stopp' : 'Spill av'}</span>
      </button>
    </>
  )
}

/**
 * Den nummererte trinnlisten. Én rad er valgt og vises på scenen; pil opp og
 * ned flytter valget. Under listen står det som gjøres med den valgte raden.
 */
function StepList({ slide }: { slide: ContentSlide }) {
  const run = useEditorStore((state) => state.run)
  const row = useStepsWorkspace((state) => state.row)
  const selectRow = useStepsWorkspace((state) => state.selectRow)
  const targets = useStepsWorkspace((state) => state.targets)
  const clearTargets = useStepsWorkspace((state) => state.clearTargets)
  const setPlaying = useStepsWorkspace((state) => state.setPlaying)
  const expand = useThemeWorkspace((state) => state.expand)
  const listRef = useRef<HTMLOListElement>(null)
  const steps = slide.presentationSteps?.steps ?? []
  const count = steps.length
  const selected = Math.min(row, count)
  const warnings = stepWarnings(slide)
  const neverShown = warnings.filter((warning) => warning.step === null)
  const step = selected > 0 ? steps[selected - 1] : null

  // En rad som ikke lenger finnes (trinnet ble slettet, eller angret bort), gir plass til den nærmeste.
  useEffect(() => {
    if (row > count) selectRow(count)
  }, [row, count, selectRow])

  const choose = (next: number): void => {
    expand()
    setPlaying(false)
    selectRow(next)
    listRef.current?.querySelector<HTMLElement>(`[data-step-index="${next}"]`)?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLOListElement>): void => {
    const moves: Record<string, number> = { ArrowUp: selected - 1, ArrowDown: selected + 1, Home: 0, End: count }
    if (!(event.key in moves)) return
    event.preventDefault()
    choose(Math.max(0, Math.min(count, moves[event.key])))
  }

  const add = (): void => {
    if (targets.length === 0) {
      notify.info('Marker det trinnet skal avdekke, direkte på sliden. Shift-klikk markerer flere.')
      return
    }
    const id = newStepId()
    const ok = run('Nytt presentasjonstrinn', (presentation) =>
      insertPresentationStep(presentation, { slideId: slide.id, index: selected, actions: [actionOf('reveal', targets)], id }),
    )
    if (ok) {
      clearTargets()
      choose(selected + 1)
    }
  }

  const stepCommand = (
    label: string,
    command: (presentation: Presentation, stepId: string) => ReturnType<typeof deletePresentationStep>,
    nextRow: number,
  ): void => {
    if (!step) return
    if (run(label, (presentation) => command(presentation, step.id))) choose(nextRow)
  }

  return (
    <ThemeGroup id="steps" title="Trinn" hint={count === 0 ? 'Marker kort eller bilder på sliden og trykk «Nytt trinn».' : undefined}>
      <ol className="steps-list" ref={listRef} aria-label="Presentasjonstrinn" onKeyDown={onKeyDown}>
        {Array.from({ length: count + 1 }, (_, index) => {
          const stepWarningsHere = index === 0 ? neverShown : warnings.filter((warning) => warning.step === index)
          return (
            <li key={index === 0 ? 'initial' : steps[index - 1].id} className="steps-list__item">
              <button
                type="button"
                className="steps-row"
                aria-current={index === selected ? 'step' : undefined}
                tabIndex={index === selected ? 0 : -1}
                data-testid="steps-row"
                data-step-index={index}
                onClick={() => choose(index)}
              >
                <span className="steps-row__number" aria-hidden="true">
                  {index === 0 ? <Icon name="slide" size={13} /> : index}
                </span>
                <span className="steps-row__text">
                  <span className="steps-row__title">{index === 0 ? 'Utgangstilstand' : `Trinn ${index}`}</span>
                  <span className="steps-row__description">
                    {index === 0 ? initialSummary(slide, count) : describeStep(slide, index)}
                  </span>
                </span>
                {stepWarningsHere.length > 0 && (
                  <span
                    className="steps-row__warning"
                    role="img"
                    aria-label={stepWarningsHere.map((warning) => warning.message).join(' ')}
                    title={stepWarningsHere.map((warning) => warning.message).join('\n')}
                  >
                    <Icon name="info" size={14} />
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ol>

      <div className="steps-list__tools" role="toolbar" aria-label="Trinnlisten">
        <button
          type="button"
          className="btn btn--sm btn--primary"
          data-testid="steps-add"
          disabled={count >= MAX_PRESENTATION_STEPS}
          title={
            count >= MAX_PRESENTATION_STEPS
              ? `En slide kan ha høyst ${MAX_PRESENTATION_STEPS} trinn`
              : targets.length > 0
                ? 'Nytt trinn etter den valgte raden som avdekker det som er markert'
                : 'Marker først det trinnet skal avdekke, direkte på sliden'
          }
          onClick={add}
        >
          <Icon name="plus" size={14} /> Nytt trinn
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--icon btn--sm"
          aria-label="Dupliser trinnet"
          title="Dupliser trinnet"
          data-testid="steps-duplicate"
          disabled={!step || count >= MAX_PRESENTATION_STEPS}
          onClick={() =>
            stepCommand(
              'Dupliser presentasjonstrinn',
              (presentation, stepId) => duplicatePresentationStep(presentation, { slideId: slide.id, stepId }),
              selected + 1,
            )
          }
        >
          <Icon name="duplicate" size={15} />
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--icon btn--sm"
          aria-label="Flytt trinnet opp"
          title="Flytt opp"
          data-testid="steps-move-up"
          disabled={!step || selected <= 1}
          onClick={() =>
            stepCommand(
              'Flytt presentasjonstrinn',
              (presentation, stepId) => movePresentationStep(presentation, { slideId: slide.id, stepId, index: selected - 2 }),
              selected - 1,
            )
          }
        >
          <Icon name="arrow-up" size={15} />
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--icon btn--sm"
          aria-label="Flytt trinnet ned"
          title="Flytt ned"
          data-testid="steps-move-down"
          disabled={!step || selected >= count}
          onClick={() =>
            stepCommand(
              'Flytt presentasjonstrinn',
              (presentation, stepId) => movePresentationStep(presentation, { slideId: slide.id, stepId, index: selected }),
              selected + 1,
            )
          }
        >
          <Icon name="arrow-down" size={15} />
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--icon btn--sm"
          aria-label="Slett trinnet"
          title="Slett trinnet. Kan angres."
          data-testid="steps-delete"
          disabled={!step}
          onClick={() =>
            stepCommand(
              'Slett presentasjonstrinn',
              (presentation, stepId) => deletePresentationStep(presentation, { slideId: slide.id, stepId }),
              selected - 1,
            )
          }
        >
          <Icon name="trash" size={15} />
        </button>
      </div>
    </ThemeGroup>
  )
}

/** Kort om utgangstilstanden, til listeraden: hvor mange elementer som venter. */
function initialSummary(slide: ContentSlide, count: number): string {
  if (count === 0) return 'Alt vises med en gang'
  const hidden = [...stepStateAt(slide, 0).values()].filter((element) => !element.visible).length
  return hidden === 0 ? 'Alt vises med en gang' : hidden === 1 ? 'Ett element venter' : `${hidden} elementer venter`
}

/** Innholdet i den valgte raden: utgangstilstanden eller ett trinn. */
function StepDetail({ slide }: { slide: ContentSlide }) {
  const row = useStepsWorkspace((state) => state.row)
  const steps = slide.presentationSteps?.steps ?? []
  const selected = Math.min(row, steps.length)
  if (selected === 0) return <InitialStateEditor slide={slide} />
  return <StepEditor slide={slide} index={selected} step={steps[selected - 1]} />
}
