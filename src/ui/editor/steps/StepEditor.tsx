/**
 * Ett presentasjonstrinn i arbeidsflaten (§ 24.1 I): hvilke handlinger det
 * gjør samtidig, hvilke mål hver handling har, og hvor lang tid den tar.
 *
 * De fire handlingene står alltid i samme rekkefølge, hver som en knapp som
 * slår den av eller på. En handling som slås på, får målene som er markert på
 * sliden; målene kan siden byttes ut eller tas bort ett og ett. Alt lagres som
 * én kommando per endring (`setPresentationStepActions`), og glidebryterne blir
 * ett angresteg når de slippes.
 */

import { setPresentationStepActions } from '../../../domain/commands'
import { DEFAULT_DIM_OPACITY, DIM_OPACITY_MAX, DIM_OPACITY_MIN, DIM_OPACITY_STEP, STEP_DEFAULT_MS, STEP_MAX_MS, stepWarnings } from '../../../domain/presentationSteps'
import type { ContentSlide, Presentation, PresentationStep, StepAction } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'
import { notify } from '../../../state/toast'
import { RangeControl } from '../../components/controls/RangeControl'
import { Icon } from '../../components/Icon'
import { ThemeGroup } from '../theme/ThemeGroup'
import { MarkingBar, TargetChips } from './MarkingBar'
import {
  STEP_ACTION_KINDS,
  targetsOf,
  toggleAction,
  withDim,
  withDuration,
  withTargets,
  type StepActionKind,
} from './stepActions'
import { useStepsWorkspace } from './stepsWorkspaceStore'

/** Hva hver handling heter, og hva den gjør, i flatens egne ord. */
export const STEP_ACTION_TEXT: Record<StepActionKind, { label: string; hint: string }> = {
  reveal: { label: 'Avdekk', hint: 'Viser målene, som var skjult til nå.' },
  hide: { label: 'Skjul', hint: 'Skjuler målene. Plassen deres står tom.' },
  highlight: { label: 'Fremhev', hint: 'Toner ned alt annet som vises, så målene står fram.' },
  'clear-highlight': { label: 'Opphev fremheving', hint: 'Alt som vises, får full styrke igjen.' },
}

/** Varighetene glidebryteren går mellom. 0 er momentant. */
const DURATION_STEPS = [0, 50, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000].filter(
  (value) => value <= STEP_MAX_MS,
)

/** Handlingene til trinnet `stepId` slik de står i `presentation` (et utkast under et drag, eller det lagrede). */
function actionsIn(presentation: Presentation, slideId: string, stepId: string): readonly StepAction[] {
  const slide = presentation.slides.find((candidate) => candidate.id === slideId)
  if (!slide || slide.kind !== 'content') return []
  return slide.presentationSteps?.steps.find((step) => step.id === stepId)?.actions ?? []
}

export function StepEditor({ slide, index, step }: { slide: ContentSlide; index: number; step: PresentationStep }) {
  const run = useEditorStore((state) => state.run)
  const marked = useStepsWorkspace((state) => state.targets)
  const warnings = stepWarnings(slide).filter((warning) => warning.step === index)

  const save = (label: string, update: (actions: readonly StepAction[]) => StepAction[]): boolean =>
    run(label, (presentation) =>
      setPresentationStepActions(presentation, {
        slideId: slide.id,
        stepId: step.id,
        actions: update(actionsIn(presentation, slide.id, step.id)),
      }),
    )

  const toggle = (kind: StepActionKind, on: boolean): void => {
    if (!on && step.actions.length === 1) {
      notify.info('Et trinn gjør minst én ting. Slett trinnet hvis det ikke skal gjøre noe.')
      return
    }
    if (on && kind !== 'clear-highlight' && marked.length === 0) {
      notify.info(`Marker først på sliden hva «${STEP_ACTION_TEXT[kind].label}» skal gjelde. Shift-klikk markerer flere.`)
      return
    }
    save(on ? `${STEP_ACTION_TEXT[kind].label} i trinn ${index}` : `Fjern ${STEP_ACTION_TEXT[kind].label.toLowerCase()}`, (actions) =>
      toggleAction(actions, kind, on, marked),
    )
  }

  const setTargets = (kind: StepActionKind, targets: readonly string[]): void => {
    if (targets.length === 0) {
      notify.info('En handling trenger minst ett mål. Slå av handlingen hvis den ikke skal gjelde noe.')
      return
    }
    save(`Endre mål i trinn ${index}`, (actions) => withTargets(actions, kind, targets))
  }

  return (
    <ThemeGroup id="steps-detail" title={`Trinn ${index}`} wide>
      <MarkingBar slide={slide} />

      <ul className="step-actions" aria-label={`Handlinger i trinn ${index}`}>
        {STEP_ACTION_KINDS.map((kind) => {
          const action = step.actions.find((candidate) => candidate.kind === kind) ?? null
          const on = action !== null
          const targets = targetsOf(step.actions, kind)
          const duration = action?.durationMs ?? STEP_DEFAULT_MS[kind]
          const target = `${slide.id}:${step.id}:${kind}`
          return (
            <li key={kind} className="step-action" data-on={on ? '' : undefined} data-action={kind}>
              <button
                type="button"
                className="step-action__toggle"
                aria-pressed={on}
                title={STEP_ACTION_TEXT[kind].hint}
                data-testid={`steps-action-${kind}`}
                onClick={() => toggle(kind, !on)}
              >
                <span className="step-action__check" aria-hidden="true">
                  {on && <Icon name="check" size={12} />}
                </span>
                {STEP_ACTION_TEXT[kind].label}
              </button>

              {on && (
                <div className="step-action__body">
                  {kind !== 'clear-highlight' && (
                    <div className="step-action__targets">
                      <TargetChips
                        slide={slide}
                        targets={targets}
                        onRemove={(removed) => setTargets(kind, targets.filter((id) => id !== removed))}
                      />
                      {marked.length > 0 && (
                        <>
                          <button
                            type="button"
                            className="btn btn--sm steps-mini"
                            title="Bytt ut målene med det som er markert på sliden"
                            data-testid="steps-use-marked"
                            onClick={() => setTargets(kind, marked)}
                          >
                            Bruk markerte
                          </button>
                          <button
                            type="button"
                            className="btn btn--sm steps-mini"
                            title="Legg det som er markert på sliden til målene"
                            data-testid="steps-add-marked"
                            onClick={() => setTargets(kind, [...targets, ...marked])}
                          >
                            <Icon name="plus" size={12} /> Legg til
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  <div className="step-action__controls">
                    <RangeControl
                      label="Varighet"
                      unit="ms"
                      value={duration}
                      steps={DURATION_STEPS}
                      target={`${target}:duration`}
                      historyLabel={`Varighet i trinn ${index}`}
                      testId="steps-duration"
                      valueNote={duration === 0 ? 'momentant' : undefined}
                      command={(presentation, value) =>
                        setPresentationStepActions(presentation, {
                          slideId: slide.id,
                          stepId: step.id,
                          actions: withDuration(actionsIn(presentation, slide.id, step.id), kind, value),
                        })
                      }
                      adornment={
                        <button
                          type="button"
                          className={duration === 0 ? 'btn btn--sm btn--active steps-mini' : 'btn btn--sm steps-mini'}
                          aria-pressed={duration === 0}
                          title={duration === 0 ? `Tilbake til standard (${STEP_DEFAULT_MS[kind]} ms)` : 'Endringen skjer uten animasjon'}
                          data-testid="steps-instant"
                          onClick={() =>
                            save(`Varighet i trinn ${index}`, (actions) =>
                              withDuration(actions, kind, duration === 0 ? STEP_DEFAULT_MS[kind] : 0),
                            )
                          }
                        >
                          Momentant
                        </button>
                      }
                    />
                    {kind === 'highlight' && action?.kind === 'highlight' && (
                      <RangeControl
                        label="Resten vises med"
                        unit="%"
                        value={Math.round((action.dimOpacity ?? DEFAULT_DIM_OPACITY) * 100)}
                        min={Math.round(DIM_OPACITY_MIN * 100)}
                        max={Math.round(DIM_OPACITY_MAX * 100)}
                        step={Math.round(DIM_OPACITY_STEP * 100)}
                        target={`${target}:dim`}
                        historyLabel={`Nedtoning i trinn ${index}`}
                        testId="steps-dim"
                        valueNote="av vanlig styrke"
                        command={(presentation, value) =>
                          setPresentationStepActions(presentation, {
                            slideId: slide.id,
                            stepId: step.id,
                            actions: withDim(actionsIn(presentation, slide.id, step.id), value / 100),
                          })
                        }
                      />
                    )}
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {warnings.length > 0 && (
        <ul className="steps-warnings" data-testid="steps-warnings">
          {warnings.map((warning) => (
            <li key={`${warning.code}:${warning.targetIds.join(',')}`}>
              <Icon name="info" size={14} /> {warning.message}
            </li>
          ))}
        </ul>
      )}
    </ThemeGroup>
  )
}
