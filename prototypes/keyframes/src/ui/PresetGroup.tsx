/** Hurtiginnstillinger: ett trykk setter dem, og det valgte kan lagres som en ny. */

import { useState } from 'react'
import { MenuButton } from '../../../../src/ui/components/MenuButton'
import { PROPERTY_LABELS, presetsFor } from '../model/presets'
import type { ElementDef, ElementState, Preset, Property } from '../model/types'
import { allPresets, usePrototype } from '../store'
import { Group } from './controls'

interface Draft {
  id?: string
  name: string
  properties: readonly Property[]
}

const same = (a: ElementState, b: ElementState, property: Property): boolean => {
  switch (property) {
    case 'opacity':
      return (a.opacity ?? 100) === (b.opacity ?? 100)
    case 'offset':
      return (a.x ?? 0) === (b.x ?? 0) && (a.y ?? 0) === (b.y ?? 0) && a.edge === b.edge
    case 'timing':
      return JSON.stringify(a.timing ?? {}) === JSON.stringify(b.timing ?? {})
    default:
      return a[property] === b[property]
  }
}

export function PresetGroup({ elements, states }: { elements: readonly ElementDef[]; states: readonly ElementState[] }) {
  const doc = usePrototype((state) => state.doc)
  const applyPreset = usePrototype((state) => state.applyPreset)
  const savePreset = usePrototype((state) => state.savePreset)
  const deletePreset = usePrototype((state) => state.deletePreset)
  const [draft, setDraft] = useState<Draft | null>(null)
  const presets = presetsFor(allPresets(doc), elements)
  const [first] = elements
  const single = elements.length === 1
  const inUse = (preset: Preset): boolean => states.every((state) => preset.properties.every((property) => same(state, preset.state, property)))
  const save = (): void => {
    if (!draft || draft.name.trim() === '' || draft.properties.length === 0) return
    savePreset({ id: draft.id, name: draft.name.trim(), family: first.family, properties: draft.properties, state: states[0] })
    setDraft(null)
  }

  if (draft) {
    return (
      <Group id="preset-form" title={draft.id ? 'Endre hurtiginnstilling' : 'Ny hurtiginnstilling'}>
        <input
          className="input input--sm"
          autoFocus
          placeholder="Navn"
          aria-label="Navn på hurtiginnstillingen"
          data-testid="preset-name"
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.key === 'Enter') save()
            if (event.key === 'Escape') setDraft(null)
          }}
        />
        <div className="kf-checks" role="group" aria-label="Hva den skal omfatte">
          {first.properties.map((property) => (
            <label key={property}>
              <input
                type="checkbox"
                checked={draft.properties.includes(property)}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    properties: event.target.checked ? [...draft.properties, property] : draft.properties.filter((other) => other !== property),
                  })
                }
              />
              {PROPERTY_LABELS[property]}
            </label>
          ))}
        </div>
        <div className="kf-commands">
          <button type="button" className="btn btn--sm btn--primary" data-testid="preset-save" disabled={draft.name.trim() === '' || draft.properties.length === 0} onClick={save}>
            Lagre
          </button>
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => setDraft(null)}>
            Avbryt
          </button>
        </div>
      </Group>
    )
  }

  return (
    <Group id="presets" title="Hurtiginnstillinger">
      <div className="kf-presets">
        {presets.map((preset) => (
          <span key={preset.id} className="kf-preset" data-own={preset.builtIn ? undefined : ''}>
            <button type="button" className="kf-chip" aria-pressed={inUse(preset)} data-testid="preset" onClick={() => applyPreset(preset)}>
              {preset.name}
            </button>
            {!preset.builtIn && (
              <MenuButton
                id={`preset-${preset.id}`}
                label={`Handlinger for ${preset.name}`}
                title={preset.name}
                tooltip="Endre eller slett"
                icon="more"
                className="btn--ghost btn--icon menu-button--icon"
                entries={() => [
                  { kind: 'action', id: 'edit', label: 'Endre til slik det valgte ser ut nå …', disabled: !single, onSelect: () => setDraft({ id: preset.id, name: preset.name, properties: preset.properties }) },
                  { kind: 'action', id: 'delete', label: 'Slett', danger: true, onSelect: () => deletePreset(preset.id) },
                ]}
              />
            )}
          </span>
        ))}
        {single && (
          <button
            type="button"
            className="kf-chip kf-chip--new"
            title="Lagre slik det valgte ser ut nå, så det kan brukes igjen"
            data-testid="preset-new"
            onClick={() => setDraft({ name: '', properties: first.properties.filter((property) => property !== 'timing') })}
          >
            + Lagre ny
          </button>
        )}
      </div>
    </Group>
  )
}
