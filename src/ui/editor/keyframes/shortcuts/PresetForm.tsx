/** Navnet på en egen hurtiginnstilling, og hva den omfatter. */

import { useEffect, useRef } from 'react'
import { MAX_KEYFRAME_PRESET_NAME_CHARS } from '../../../../domain/keyframes/model'
import { ThemeGroup } from '../../theme/ThemeGroup'
import { Note } from '../controls'
import type { Level } from '../keyframeEdits'
import { canCombine, canSave, choicesFor, type PresetChoice, type PresetDraft } from './presetDraft'

export function PresetForm({
  draft,
  level,
  onChange,
  onSave,
  onCancel,
}: {
  draft: PresetDraft
  level: Level
  onChange: (draft: PresetDraft) => void
  onSave: () => void
  onCancel: () => void
}) {
  const { preset, name, choices } = draft
  // Skjemaet er høyere enn listen det kom fra: vis hele, også knappene nederst.
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    formRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [])
  const title = !preset ? 'Ny hurtiginnstilling' : choices ? 'Endre hurtiginnstilling' : 'Gi nytt navn'
  const offered = choices ? choicesFor(level) : []
  const isChosen = ({ label }: PresetChoice): boolean => choices?.some((choice) => choice.label === label) ?? false
  const isBlocked = (choice: PresetChoice): boolean => !isChosen(choice) && !canCombine(level, choices ?? [], choice)
  return (
    <ThemeGroup id="keyframe-preset-form" title={title}>
      <form
        ref={formRef}
        className="kf-control"
        onSubmit={(event) => {
          event.preventDefault()
          if (canSave(draft)) onSave()
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          // Escape lukker skjemaet, og går ikke videre til valget på scenen.
          event.stopPropagation()
          onCancel()
        }}
      >
        <input
          className="input kf-preset-name"
          autoFocus
          placeholder="Navn"
          aria-label="Navn på hurtiginnstillingen"
          maxLength={MAX_KEYFRAME_PRESET_NAME_CHARS}
          data-testid="keyframe-preset-name"
          value={name}
          onChange={(event) => onChange({ ...draft, name: event.target.value })}
        />
        {offered.length > 0 && (
          <div className="kf-checks" role="group" aria-label="Hva den skal omfatte">
            {offered.map((choice) => (
              <label key={choice.label} data-blocked={isBlocked(choice) ? '' : undefined}>
                <input
                  type="checkbox"
                  checked={isChosen(choice)}
                  disabled={isBlocked(choice)}
                  onChange={(event) =>
                    onChange({ ...draft, choices: offered.filter((other) => (other === choice ? event.target.checked : isChosen(other))) })
                  }
                />
                {choice.label}
              </label>
            ))}
          </div>
        )}
        {offered.some(isBlocked) && <Note>Det som er grått, kan ikke lagres sammen med det som er krysset av.</Note>}
        <div className="kf-choices">
          <button type="submit" className="btn btn--sm btn--primary" data-testid="keyframe-preset-save" disabled={!canSave(draft)}>
            Lagre
          </button>
          <button type="button" className="btn btn--sm btn--ghost" onClick={onCancel}>
            Avbryt
          </button>
        </div>
      </form>
    </ThemeGroup>
  )
}
