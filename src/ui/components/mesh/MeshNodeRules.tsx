/**
 * Ett knutepunkts egne regler i en animert gradient (§ 14.2, etappe 3), som i
 * prototypen: «Lås fargen» holder fargen i ro, og fargetone, fargestyrke og
 * lyshet kan variere mer eller mindre enn i resten av gradienten. En verdi
 * som ikke er satt, følger innstillingene for hele gradienten («Felles» er
 * trykket inn); «Felles» ved en egen verdi tar den bort igjen.
 *
 * Hver glidebryter er ett utkast bundet til bevegelsen (`MeshSlider`), og
 * hver knapp én endring – ett angresteg hver, som resten av editoren.
 */

import { nodeVariation, OVERRIDE_FIELDS, type NodeColorOverride } from '../../../domain/mesh'
import { setMeshNodeRule } from '../../../domain/meshEdit'
import type { MeshFill } from '../../../domain/meshFill'
import { COLOR_VARIATION_FIELDS } from './animationFields'
import { MeshSlider } from './MeshSlider'

export interface MeshNodeRulesProps {
  /** Det endringene regnes fra. */
  value: MeshFill
  /** Det som vises: utkastet under en bevegelse, ellers fyllet. */
  shown: MeshFill
  index: number
  onStart: () => void
  onAdjust: (fill: MeshFill) => void
  onRelease: () => void
  onCancel: () => void
  onCommit: (fill: MeshFill) => void
}

export function MeshNodeRules({ value, shown, index, onStart, onAdjust, onRelease, onCancel, onCommit }: MeshNodeRulesProps) {
  if (!shown.animation) return null
  const { cols } = shown.mesh
  const variation = nodeVariation(shown.animation, Math.floor(index / cols), index % cols)
  const rule = (update: (rule: NodeColorOverride) => NodeColorOverride) => setMeshNodeRule(value, index, update)
  return (
    <div className="mesh-node-rules" data-testid="mesh-node-rules">
      <h4 className="mesh-animation__heading">I animasjonen</h4>
      <label className="mesh-animation__toggle">
        <input
          type="checkbox"
          checked={variation.locked}
          onChange={(event) => onCommit(rule((r) => ({ ...r, locked: event.target.checked || undefined })))}
          data-testid="mesh-node-locked"
        />
        Lås fargen
      </label>
      {!variation.locked && (
        <>
          {OVERRIDE_FIELDS.map((field) => {
            const { label, max, step, format } = COLOR_VARIATION_FIELDS[field]
            const inherited = variation.inherited[field]
            return (
              <div key={field} className="mesh-node-rules__field">
                <MeshSlider
                  label={label}
                  value={variation.values[field]}
                  max={max}
                  step={step}
                  shown={format(variation.values[field])}
                  onStart={onStart}
                  onAdjust={(next) => onAdjust(rule((r) => ({ ...r, [field]: next })))}
                  onRelease={onRelease}
                  onCancel={onCancel}
                  testId={`mesh-node-${field}`}
                />
                <button
                  type="button"
                  className="btn btn--sm"
                  aria-pressed={inherited}
                  disabled={inherited}
                  onClick={() => onCommit(rule((r) => ({ ...r, [field]: undefined })))}
                  title={inherited ? 'Følger innstillingen for hele gradienten' : 'Følg innstillingen for hele gradienten igjen'}
                  data-testid={`mesh-node-${field}-inherit`}
                >
                  Felles
                </button>
              </div>
            )
          })}
          <p className="hint">«Felles» betyr at punktet følger innstillingene under Animasjon. Flytt en glidebryter for å gi punktet sin egen verdi.</p>
        </>
      )}
    </div>
  )
}
