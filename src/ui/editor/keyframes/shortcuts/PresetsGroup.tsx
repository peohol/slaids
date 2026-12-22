/**
 * Hurtiginnstillingene (§ 24.2 K): ett trykk kopierer verdiene til det som er
 * valgt, og det valgte kan lagres som en ny. Bare de som passer, vises.
 */

import { useState } from 'react'
import { applyKeyframePreset, deleteKeyframePreset } from '../../../../domain/commands'
import { isBuiltInPreset, keyframePresets, presetIsApplied, presetsFor } from '../../../../domain/keyframes/presets'
import type { KeyframePreset } from '../../../../domain/keyframes/types'
import { useEditorStore } from '../../../../state/store'
import { MenuButton } from '../../../components/MenuButton'
import { ThemeGroup } from '../../theme/ThemeGroup'
import { inKeyframe, type Level } from '../keyframeEdits'
import type { KeyframeEditing } from '../useKeyframeEditing'
import { editDraft, newDraft, renameDraft, savePresetCommand, type PresetDraft } from './presetDraft'
import { PresetForm } from './PresetForm'

export function PresetsGroup({ editing, levels }: { editing: KeyframeEditing; levels: readonly Level[] }) {
  const run = useEditorStore((state) => state.run)
  const own = useEditorStore((state) => state.presentation?.keyframePresets)
  const [draft, setDraft] = useState<PresetDraft | null>(null)
  // Når skjemaet lukkes, går fokus til «Lagre ny» i stedet for å bli borte.
  const [returning, setReturning] = useState(false)
  const { pose, target } = editing
  const single = levels.length === 1 ? levels[0] : null

  const close = (): void => {
    setDraft(null)
    setReturning(true)
  }
  if (draft) {
    return (
      <PresetForm
        draft={draft}
        level={levels[0]}
        onChange={setDraft}
        onSave={() => {
          if (run('Lagre hurtiginnstilling', savePresetCommand(draft, levels[0], pose))) close()
        }}
        onCancel={close}
      />
    )
  }

  const apply = (preset: KeyframePreset): void => {
    const elementIds = levels.map(([element]) => element.id)
    run(
      preset.name,
      inKeyframe(target, (presentation, keyframeId) =>
        applyKeyframePreset(presentation, { slideId: target.slideId, keyframeId, elementIds, presetId: preset.id }),
      ),
    )
  }
  const presets = presetsFor(keyframePresets({ keyframePresets: own }), levels)
  // Et utvalg uten felles innstillinger, som et kort og et tittelpanel, har ingenting å vise.
  if (presets.length === 0 && !single) return null
  return (
    <ThemeGroup id="keyframe-presets" title="Hurtiginnstillinger">
      <div className="kf-choices kf-presets">
        {presets.map((preset) => (
          <span key={preset.id} className="kf-preset">
            <button
              type="button"
              className="kf-chip"
              aria-pressed={levels.every((level) => presetIsApplied(preset, level, pose))}
              data-testid="keyframe-preset"
              onClick={() => apply(preset)}
            >
              {preset.name}
            </button>
            {!isBuiltInPreset(preset.id) && (
              <MenuButton
                id={`keyframe-preset-${preset.id}`}
                label={`Handlinger for ${preset.name}`}
                title={preset.name}
                tooltip="Endre eller slett"
                icon="more"
                className="btn--ghost btn--icon menu-button--icon"
                testId="keyframe-preset-menu"
                entries={() => [
                  { kind: 'action', id: 'rename', label: 'Gi nytt navn …', onSelect: () => setDraft(renameDraft(preset)) },
                  {
                    kind: 'action',
                    id: 'edit',
                    label: 'Endre til slik det valgte ser ut nå …',
                    disabled: !single,
                    onSelect: () => setDraft(editDraft(preset)),
                  },
                  {
                    kind: 'action',
                    id: 'delete',
                    label: 'Slett',
                    danger: true,
                    onSelect: () => run('Slett hurtiginnstilling', (presentation) => deleteKeyframePreset(presentation, { presetId: preset.id })),
                  },
                ]}
              />
            )}
          </span>
        ))}
        {single && (
          <button
            type="button"
            className="kf-chip kf-chip--new"
            autoFocus={returning}
            title="Lagre slik det valgte ser ut nå, så det kan brukes igjen"
            data-testid="keyframe-preset-new"
            onClick={() => setDraft(newDraft(single))}
          >
            + Lagre ny
          </button>
        )}
      </div>
    </ThemeGroup>
  )
}
