/**
 * Det som er markert på sliden, og målene til en handling, som små brikker med
 * navn (§ 24.1 I).
 *
 * Markeringen er hvordan mål velges: et trykk på et kort eller et bilde på
 * scenen markerer det, Shift-klikk (eller «Marker flere» for en finger) legger
 * til flere, og «Velg gruppen rundt» bytter det sist markerte ut med gruppen
 * det står i – samme hierarki som sonestien. Gruppen står for elementene som
 * til enhver tid ligger under den.
 */

import { elementLabel } from '../../../domain/presentationSteps'
import type { ContentSlide } from '../../../domain/types'
import { Icon } from '../../components/Icon'
import { enclosingGroup, groupHasVideo, isGroupTarget } from './stepTargets'
import { useStepsWorkspace } from './stepsWorkspaceStore'

/** Målene som brikker. `onRemove` gir hver brikke en ×. */
export function TargetChips({
  slide,
  targets,
  onRemove,
  onSelect,
}: {
  slide: ContentSlide
  targets: readonly string[]
  onRemove?: (target: string) => void
  /** Et trykk på brikken markerer målet på sliden. */
  onSelect?: (target: string) => void
}) {
  const select = useStepsWorkspace((state) => state.setTargets)
  const choose = onSelect ?? ((target: string) => select([target]))
  return (
    <ul className="steps-chips">
      {targets.map((target) => {
        const label = elementLabel(slide, target)
        const group = isGroupTarget(slide, target)
        return (
          <li key={target} className="steps-chip" data-group={group ? '' : undefined} data-testid="steps-target-chip" data-target={target}>
            <button type="button" className="steps-chip__label" title="Marker på sliden" onClick={() => choose(target)}>
              <Icon name={group ? 'zones' : 'card'} size={12} />
              <span>{label}</span>
              {group && groupHasVideo(slide, target) && <span className="steps-chip__note">video påvirkes ikke</span>}
            </button>
            {onRemove && (
              <button
                type="button"
                className="steps-chip__remove"
                aria-label={`Ta bort ${label}`}
                title="Ta bort"
                onClick={() => onRemove(target)}
              >
                <Icon name="close" size={11} />
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Markeringen på sliden, med veien opp til gruppen rundt og veien ut. */
export function MarkingBar({ slide }: { slide: ContentSlide }) {
  const targets = useStepsWorkspace((state) => state.targets)
  const setTargets = useStepsWorkspace((state) => state.setTargets)
  const toggleTarget = useStepsWorkspace((state) => state.toggleTarget)
  const clearTargets = useStepsWorkspace((state) => state.clearTargets)
  const multi = useStepsWorkspace((state) => state.multi)
  const setMulti = useStepsWorkspace((state) => state.setMulti)
  const last = targets.at(-1) ?? null
  const group = last ? enclosingGroup(slide, last) : null

  return (
    <div className="steps-marking" data-testid="steps-marking">
      <span className="steps-marking__label">Markert</span>
      {targets.length === 0 ? (
        <span className="hint steps-marking__empty">Trykk på kort og bilder på sliden. Shift-klikk markerer flere.</span>
      ) : (
        <TargetChips slide={slide} targets={targets} onRemove={toggleTarget} />
      )}
      <span className="steps-marking__tools">
        <button
          type="button"
          className="btn btn--sm steps-mini"
          disabled={!group}
          title={group ? 'Bytt det sist markerte ut med gruppen det står i' : 'Det sist markerte er allerede hele sliden'}
          data-testid="steps-select-group"
          onClick={() => {
            if (!last || !group) return
            setTargets([...targets.filter((target) => target !== last), group])
          }}
        >
          <Icon name="zones" size={13} /> Gruppen rundt
        </button>
        <button
          type="button"
          className={multi ? 'btn btn--sm btn--active steps-mini' : 'btn btn--sm steps-mini'}
          aria-pressed={multi}
          title="Et trykk på sliden legger til eller tar bort, i stedet for å bytte ut markeringen"
          data-testid="steps-multi"
          onClick={() => setMulti(!multi)}
        >
          <Icon name="check" size={13} /> Marker flere
        </button>
        {targets.length > 0 && (
          <button
            type="button"
            className="btn btn--ghost btn--icon btn--sm"
            aria-label="Fjern markeringen"
            title="Fjern markeringen"
            data-testid="steps-clear-marking"
            onClick={clearTargets}
          >
            <Icon name="close" size={14} />
          </button>
        )}
      </span>
    </div>
  )
}
