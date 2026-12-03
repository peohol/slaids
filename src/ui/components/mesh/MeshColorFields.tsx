/**
 * Fargen til et knutepunkt i mesh-editoren (§ 14.2): paletten og systemets
 * fargevelger som ellers i Slaids, og lyshet, fargestyrke og fargetone
 * (OKLCH) hver for seg for finjustering, med spor som viser fargene de gir.
 *
 * En glidebryter som dras eller holdes med en piltast, er ett utkast bundet
 * til selve bevegelsen (`onStart` … `onRelease`): ett angresteg. Avbryter
 * nettleseren bevegelsen (rulling, tapt grep), lagres ingenting
 * (`onCancel`). Paletten, systemets fargevelger og heksadesimalfeltet gir én
 * endring hver. Heksfeltet og systemets velger går via 8-bits sRGB, så de
 * lagrer bare når fargen faktisk er en annen – ellers kunne et klikk alene
 * endret fargen litt.
 *
 * Fargeprøven og sporene males med motorens egen sRGB-kartlegging
 * (`oklchToHex`), slik lerretet tegner – ikke med CSS-OKLCH, som en skjerm
 * med større fargerom kunne vist sterkere. En farge skjermen ikke kan vise
 * (utenfor sRGB), merkes; den tegnes med redusert fargestyrke, og «Bruk den»
 * lagrer det som vises.
 */

import { useId, useState, type ReactNode } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { MAX_CHROMA, hexToOklch, isOklchInGamut, oklchToHex, type Oklch } from '../../../domain/mesh'
import { displayableChroma } from '../../../domain/meshFill'
import { ColorSwatchGrid } from '../ColorPicker'

export interface MeshColorFieldsProps {
  color: Oklch
  /** En glidebryter begynner å bevege seg (pekeren eller en tast ned). */
  onStart: () => void
  /** Ett trinn i en glidebryter som dras: vises, men lagres ikke ennå. */
  onAdjust: (color: Oklch) => void
  /** Glidebryteren er sluppet: utkastet blir én endring. */
  onRelease: () => void
  /** Nettleseren avbrøt bevegelsen: utkastet legges tilbake uten å lagres. */
  onCancel: () => void
  /** Én ferdig endring. */
  onCommit: (color: Oklch) => void
}

/** Et spor med fargene en kanal gir, fra venstre til høyre. */
function track(steps: number, at: (t: number) => Oklch): string {
  const colors = Array.from({ length: steps }, (_, i) => oklchToHex(at(i / (steps - 1))))
  return `linear-gradient(to right, ${colors.join(', ')})`
}

/** Tastene som flytter en glidebryter. */
const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'])

const decimal = (value: number, digits: number) => value.toFixed(digits).replace('.', ',')

export function MeshColorFields({ color, onStart, onAdjust, onRelease, onCancel, onCommit }: MeshColorFieldsProps) {
  const gesture = { onStart, onRelease, onCancel }
  const hex = oklchToHex(color)
  const limit = displayableChroma(color)
  const inGamut = isOklchInGamut(color, 'srgb')
  // Det som er skrevet i heksfeltet, så lenge det gjelder den samme fargen.
  const [draft, setDraft] = useState<{ source: string; text: string } | null>(null)
  const text = draft && draft.source === hex ? draft.text : hex

  const commitHex = (value: string) => {
    setDraft(null)
    const parsed = hexToOklch(value.trim().startsWith('#') ? value.trim() : `#${value.trim()}`, color.h)
    if (parsed && oklchToHex(parsed) !== hex) onCommit(parsed)
  }

  return (
    <div className="mesh-color" data-testid="mesh-color">
      <div className="mesh-color__row">
        <Popover.Root>
          <Popover.Trigger asChild>
            <button type="button" className="btn color-trigger" aria-label="Velg farge fra paletten" data-testid="mesh-node-color">
              <span className="color-trigger__chip" style={{ background: hex }} />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content className="popover" sideOffset={6}>
              <ColorSwatchGrid
                value={hex}
                onSelect={(picked) => {
                  const parsed = hexToOklch(picked, color.h)
                  if (parsed && oklchToHex(parsed) !== hex) onCommit(parsed)
                }}
              />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <label className="gradient-number">
          <span className="gradient-number__label">Heks</span>
          <input
            className="input mesh-color__hex"
            value={text}
            spellCheck={false}
            onChange={(event) => setDraft({ source: hex, text: event.target.value })}
            onBlur={(event) => commitHex(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && commitHex(event.currentTarget.value)}
            data-testid="mesh-node-hex"
          />
        </label>
      </div>
      <Channel
        label="Lyshet"
        value={color.l}
        max={1}
        step={0.005}
        shown={`${Math.round(color.l * 100)} %`}
        background={track(9, (t) => ({ ...color, l: t }))}
        onAdjust={(l) => onAdjust({ ...color, l })}
        {...gesture}
        testId="mesh-node-lightness"
      />
      <Channel
        label="Fargestyrke"
        value={color.c}
        max={MAX_CHROMA}
        step={0.002}
        shown={decimal(color.c, 3)}
        background={track(9, (t) => ({ ...color, c: t * MAX_CHROMA }))}
        onAdjust={(c) => onAdjust({ ...color, c })}
        {...gesture}
        testId="mesh-node-chroma"
      />
      <Channel
        label="Fargetone"
        value={color.h}
        max={359}
        step={1}
        shown={`${Math.round(color.h)}°`}
        background={track(13, (t) => ({ ...color, h: t * 360 }))}
        onAdjust={(h) => onAdjust({ ...color, h })}
        {...gesture}
        testId="mesh-node-hue"
      />
      {!inGamut && (
        <p className="hint mesh-color__gamut" role="status" data-testid="mesh-node-gamut">
          {`Fargen er sterkere enn skjermen kan vise, så den tegnes med fargestyrke ${decimal(limit, 3)}. `}
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={() => onCommit({ ...color, c: limit })}
            data-testid="mesh-node-gamut-fix"
          >
            Bruk den
          </button>
        </p>
      )}
    </div>
  )
}

function Channel({
  label,
  value,
  max,
  step,
  shown,
  background,
  onStart,
  onAdjust,
  onRelease,
  onCancel,
  testId,
}: {
  label: string
  value: number
  max: number
  step: number
  shown: ReactNode
  background: string
  onStart: () => void
  onAdjust: (value: number) => void
  onRelease: () => void
  onCancel: () => void
  testId: string
}) {
  const id = useId()
  return (
    <div className="mesh-color__channel">
      <label htmlFor={id} className="mesh-color__label">
        {label}
      </label>
      <input
        id={id}
        type="range"
        className="mesh-color__range"
        min={0}
        max={max}
        step={step}
        value={value}
        style={{ background }}
        aria-valuetext={String(shown)}
        onChange={(event) => onAdjust(Number(event.target.value))}
        onPointerDown={onStart}
        onPointerUp={onRelease}
        onPointerCancel={onCancel}
        onLostPointerCapture={onCancel}
        // En tast som holdes, gjentas: bevegelsen begynner bare ved det første trykket.
        onKeyDown={(event) => SLIDER_KEYS.has(event.key) && !event.repeat && onStart()}
        // Bare tasten som beveger, slipper; Escape som legger tilbake, gjør det ikke.
        onKeyUp={(event) => SLIDER_KEYS.has(event.key) && onRelease()}
        onBlur={onRelease}
        data-testid={testId}
      />
      <span className="mesh-color__value">{shown}</span>
    </div>
  )
}
