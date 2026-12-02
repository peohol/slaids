/**
 * Fargevelgeren for et fyll (§ 14.1, etappe 3): «Standard / Ensfarget /
 * Gradient».
 *
 * Den som bare vil ha en farge, møter paletten slik den alltid har vært; en
 * gradient velges fra biblioteket eller lages under «Gradient», og redigeres i
 * den felles editoren. Er gradientene ikke slått på, er velgeren bare
 * paletten – nøyaktig som før.
 */

import { useEffect, useState } from 'react'
import { fillCss, gradientFillsEnabled, isGradientFill, type Fill } from '../../../domain/fill'
import type { Gradient } from '../../../domain/gradient'
import { BUILT_IN_GRADIENTS, startingGradient, type LibraryGradient } from '../../../domain/gradientLibrary'
import { ensureGradientLibrary, useGradientLibrary } from '../../../state/gradientLibrary'
import { ColorSwatchGrid, type InheritedColor } from '../ColorPicker'
import { Icon } from '../Icon'
import { ContrastNote } from './ContrastNote'
import { GradientDialog } from './GradientDialog'
import { GradientLibraryDialog } from './GradientLibraryDialog'
import { GradientSwatches } from './GradientSwatches'

export type FillMode = 'standard' | 'solid' | 'gradient'

const MODE_LABELS: Record<FillMode, string> = {
  standard: 'Standard',
  solid: 'Ensfarget',
  gradient: 'Gradient',
}

export interface FillPickerProps {
  /** Fyllet som er i bruk – også det arvede, når «Standard» er valget. */
  value: Fill
  onSelect: (fill: Fill) => void
  inherited?: InheritedColor
  /** Bredde/høyde for det som fylles, når editoren åpnes. Standard 16:9. */
  objectAspect?: () => number
  /** Hva som fylles, i editorens overskrift og for skjermlesere. */
  objectLabel?: string
}

export function FillPicker(props: FillPickerProps) {
  if (!gradientFillsEnabled()) {
    return <ColorSwatchGrid value={props.value} onSelect={props.onSelect} inherited={props.inherited} />
  }
  return <FillModes {...props} />
}

function FillModes({ value, onSelect, inherited, objectAspect, objectLabel = 'Fyllet' }: FillPickerProps) {
  const inForce: FillMode = inherited?.active ? 'standard' : isGradientFill(value) ? 'gradient' : 'solid'
  // Et valg av fane som ikke er brukt ennå, gjelder til fyllet endres.
  const [viewing, setViewing] = useState<{ mode: FillMode; from: FillMode } | null>(null)
  const mode = viewing && viewing.from === inForce ? viewing.mode : inForce
  const [editing, setEditing] = useState(false)
  const [aspect, setAspect] = useState(16 / 9)
  const [managing, setManaging] = useState(false)
  // Den egne gradienten fyllet sist ble valgt fra, så endringer kan lagres tilbake i den.
  const [originId, setOriginId] = useState<string | null>(null)
  const saved = useGradientLibrary((state) => state.saved)
  const origin = saved.find((entry) => entry.id === originId) ?? null
  const own = inherited?.active ? null : value

  useEffect(() => ensureGradientLibrary(), [])

  const openEditor = () => {
    setAspect(objectAspect?.() ?? 16 / 9)
    setEditing(true)
  }

  const choose = (entry: LibraryGradient) => {
    setOriginId(entry.id)
    onSelect(entry.gradient)
  }

  const startNew = () => {
    setOriginId(null)
    onSelect(startingGradient(value))
    openEditor()
  }

  const modes: FillMode[] = inherited ? ['standard', 'solid', 'gradient'] : ['solid', 'gradient']

  return (
    <div className="fill-picker" data-testid="fill-picker" data-dialog-open={editing || managing ? '' : undefined}>
      <div className="segmented fill-picker__modes" role="group" aria-label="Fyll">
        {modes.map((entry) => (
          <button
            key={entry}
            type="button"
            className="btn btn--sm"
            aria-pressed={mode === entry}
            data-testid={`fill-mode-${entry}`}
            onClick={() => {
              if (entry === 'standard') {
                setViewing(null)
                if (!inherited?.active) inherited?.onSelect()
              } else setViewing({ mode: entry, from: inForce })
            }}
          >
            {MODE_LABELS[entry]}
          </button>
        ))}
      </div>

      {mode === 'standard' && inherited && (
        <div className="fill-picker__standard" data-testid="fill-standard">
          <span className="palette__swatch" style={{ background: fillCss(inherited.color) }} />
          <span>{inherited.label}</span>
        </div>
      )}

      {mode === 'solid' && <ColorSwatchGrid value={own === null || isGradientFill(own) ? null : own} onSelect={onSelect} />}

      {mode === 'gradient' && (
        <div className="fill-picker__gradients">
          <div className="fill-picker__current">
            {own !== null && isGradientFill(own) ? (
              <>
                <span className="fill-picker__chip" style={{ background: fillCss(own) }} />
                <button type="button" className="btn btn--sm" onClick={openEditor} data-testid="fill-gradient-edit">
                  <Icon name="edit" /> Rediger …
                </button>
              </>
            ) : (
              <button type="button" className="btn btn--sm" onClick={startNew} data-testid="fill-gradient-new">
                <Icon name="plus" /> Ny gradient
              </button>
            )}
          </div>
          <ContrastNote fill={own !== null && isGradientFill(own) ? own : null} />
          <h4 className="fill-picker__heading">Innebygde</h4>
          <GradientSwatches entries={BUILT_IN_GRADIENTS} value={own} label="Innebygde gradienter" onSelect={choose} />
          <div className="fill-picker__heading-row">
            <h4 className="fill-picker__heading">Mine</h4>
            {saved.length > 0 && (
              <button
                type="button"
                className="btn btn--sm btn--ghost"
                onClick={() => setManaging(true)}
                data-testid="gradient-library-manage"
              >
                Ordne …
              </button>
            )}
          </div>
          {saved.length > 0 ? (
            <GradientSwatches entries={saved} value={own} label="Mine gradienter" onSelect={choose} />
          ) : (
            <p className="hint">Lagre en gradient fra editoren for å bruke den igjen.</p>
          )}
        </div>
      )}

      {/*
        Dialogene ligger i velgerens tre, så en popover rundt velgeren regner et
        trykk i dem som et trykk inni seg og blir stående. Men den skal ikke
        holde fokus der det var (`focusKeeping`): feltene i dialogene skal kunne
        få det.
      */}
      <div className="fill-picker__dialogs" onMouseDown={(event) => event.stopPropagation()}>
        {editing && own !== null && isGradientFill(own) && (
          <GradientDialog
            open
            onOpenChange={setEditing}
            value={own}
            onChange={(gradient: Gradient) => onSelect(gradient)}
            objectAspect={aspect}
            objectLabel={objectLabel}
            origin={origin}
            onSaved={(entry) => setOriginId(entry.id)}
          />
        )}
        {managing && <GradientLibraryDialog open onOpenChange={setManaging} />}
      </div>
    </div>
  )
}

/** Omtrent proporsjonene til en overskriftspille, som aksenten fyller. */
export const PILL_ASPECT = 5

/**
 * Proporsjonene til det første elementet `selector` finner, målt når editoren
 * åpnes – eller `fallback` når det ikke er på skjermen. Ethvert eksemplar av
 * objektet har de samme proporsjonene, også miniatyren.
 */
export function measuredAspect(selector: string, fallback = 16 / 9): () => number {
  return () => {
    const box = document.querySelector(selector)?.getBoundingClientRect()
    return box && box.width > 0 && box.height > 0 ? box.width / box.height : fallback
  }
}
