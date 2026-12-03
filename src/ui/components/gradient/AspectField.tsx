/**
 * Proporsjonene til gradientflaten (§ 14.1): «Følger objektet», «Kvadratisk»
 * eller «Egne» med et tall. Den samme for alle gradienttypene, også mesh
 * (§ 14.2).
 */

import { useState } from 'react'
import { formatRatio } from './format'
import { NumberField } from './NumberField'

type AspectChoice = 'object' | 'square' | 'custom'

/**
 * Hva proporsjonene vises som. «Egne» som tilfeldigvis er 1, er fortsatt
 * «Egne» når det er det som ble valgt – ellers kunne et kvadratisk objekt
 * aldri få egne tall, for de begynner på objektets proporsjoner.
 */
function aspectChoice(aspectRatio: number | null, customChosen: boolean): AspectChoice {
  if (aspectRatio === null) return 'object'
  return aspectRatio === 1 && !customChosen ? 'square' : 'custom'
}

export function AspectField({
  aspectRatio,
  objectAspect,
  onCommit,
}: {
  aspectRatio: number | null
  /** Bredde/høyde for det som fylles: der «Egne» begynner. */
  objectAspect: number
  onCommit: (aspectRatio: number | null) => void
}) {
  const [customChosen, setCustomChosen] = useState(false)
  const choice = aspectChoice(aspectRatio, customChosen)
  return (
    <div className="gradient-editor__fields">
      <label className="gradient-number">
        <span className="gradient-number__label">Proporsjoner</span>
        <select
          className="select"
          value={choice}
          data-testid="gradient-aspect"
          onChange={(event) => {
            const next = event.target.value as AspectChoice
            setCustomChosen(next === 'custom')
            onCommit(next === 'object' ? null : next === 'square' ? 1 : objectAspect)
          }}
        >
          <option value="object">Følger objektet</option>
          <option value="square">Kvadratisk</option>
          <option value="custom">Egne</option>
        </select>
      </label>
      {choice === 'custom' && (
        <NumberField
          label="Bredde per høyde"
          value={aspectRatio ?? objectAspect}
          step={0.1}
          format={formatRatio}
          onCommit={onCommit}
          testId="gradient-aspect-ratio"
        />
      )}
    </div>
  )
}
