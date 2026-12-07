/**
 * Utgangstilstanden (§ 24.1 C regel 1): det publikum ser når sliden kommer
 * inn forfra, element for element.
 *
 * Uten noe valg avledes den av trinnene: et element som avdekkes før det noen
 * gang skjules, venter skjult. Hvert element kan overstyres til «Synlig» eller
 * «Skjult», og «Automatisk» tar overstyringen bort igjen. En overstyring på en
 * gruppe gjelder elementene under den som ikke har sin egen; den vises som
 * kilden i raden.
 */

import { setStepInitialVisibility } from '../../../domain/commands'
import { eligibleElements, elementLabel, initialVisibility } from '../../../domain/presentationSteps'
import type { ContentSlide } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'
import { ThemeGroup } from '../theme/ThemeGroup'
import { MarkingBar, TargetChips } from './MarkingBar'
import { isGroupTarget } from './stepTargets'
import { useStepsWorkspace } from './stepsWorkspaceStore'

type Choice = 'auto' | 'visible' | 'hidden'

const CHOICES: readonly { value: Choice; label: string }[] = [
  { value: 'auto', label: 'Automatisk' },
  { value: 'visible', label: 'Synlig' },
  { value: 'hidden', label: 'Skjult' },
]

export function InitialStateEditor({ slide }: { slide: ContentSlide }) {
  const run = useEditorStore((state) => state.run)
  const marked = useStepsWorkspace((state) => state.targets)
  const setMarked = useStepsWorkspace((state) => state.setTargets)
  const hasSteps = (slide.presentationSteps?.steps.length ?? 0) > 0
  const overrides = slide.presentationSteps?.initialVisibility ?? {}
  const resolved = initialVisibility(slide)
  // Elementene i lesefølge, og grupper som er overstyrt eller markert nå – de kan også få et valg.
  const groups = [...new Set([...Object.keys(overrides), ...marked])].filter((id) => isGroupTarget(slide, id))
  const rows = [...groups, ...eligibleElements(slide)]

  const choose = (target: string, choice: Choice): void => {
    run('Utgangstilstand', (presentation) =>
      setStepInitialVisibility(presentation, {
        slideId: slide.id,
        targetId: target,
        visibility: choice === 'auto' ? null : choice,
      }),
    )
  }

  return (
    <ThemeGroup
      id="steps-initial"
      title="Utgangstilstand"
      wide
      hint={
        hasSteps
          ? 'Det publikum ser når sliden kommer inn. «Automatisk» skjuler det som avdekkes i et senere trinn.'
          : 'Sliden har ingen trinn ennå, så alt vises med en gang. Utgangstilstanden kan velges når det finnes trinn.'
      }
    >
      <MarkingBar slide={slide} />
      <ul className="steps-initial" aria-label="Utgangstilstand per element">
        {rows.map((target) => {
          const group = isGroupTarget(slide, target)
          const own = overrides[target] as 'visible' | 'hidden' | undefined
          const choice: Choice = own ?? 'auto'
          const state = resolved.get(target)
          const automatic =
            choice === 'auto' && state
              ? state.source === 'group'
                ? `Fra gruppen: ${state.visible ? 'synlig' : 'skjult'}`
                : state.visible
                  ? 'Synlig'
                  : 'Skjult til det avdekkes'
              : null
          return (
            <li
              key={target}
              className="steps-initial__row"
              data-marked={marked.includes(target) ? '' : undefined}
              data-hidden={state && !state.visible ? '' : undefined}
            >
              <span className="steps-initial__name">
                <TargetChips slide={slide} targets={[target]} onSelect={(id) => setMarked([id])} />
                {automatic && <span className="steps-initial__auto">{automatic}</span>}
              </span>
              <span className="steps-segmented" role="group" aria-label={`Utgangstilstand for ${elementLabel(slide, target)}`}>
                {CHOICES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={choice === option.value}
                    disabled={!hasSteps}
                    className="steps-segmented__option"
                    data-testid="steps-initial"
                    data-target={target}
                    data-value={option.value}
                    data-group={group ? '' : undefined}
                    onClick={() => choice !== option.value && choose(target, option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </span>
            </li>
          )
        })}
      </ul>
    </ThemeGroup>
  )
}
