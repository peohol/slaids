/**
 * Fargevelger i OKLCH: lyshet, fargestyrke og fargetone hver for seg, med
 * spor som viser fargene de gir. Heksadesimal inntasting og nettleserens egen
 * fargevelger går via sRGB og brukes bare når verdien faktisk endres. Hver
 * gang et annet punkt velges, får editoren ny tilstand (`key`). Farger utenfor skjermens fargerom merkes; de vises
 * med redusert fargestyrke (samme regel som i tegningen).
 */

import { useState } from 'react'
import {
  MAX_CHROMA,
  hexToOklch,
  isOklchInGamut,
  maxChromaInGamut,
  oklchCss,
  oklchToHex,
  type Oklch,
  type TargetGamut,
} from '../../../../src/domain/mesh'
import { Slider } from './controls'

const steps = (n: number, at: (t: number) => Oklch) =>
  `linear-gradient(to right, ${Array.from({ length: n }, (_, i) => oklchCss(at(i / (n - 1)))).join(', ')})`

export function ColorEditor({ color, onChange, gamut }: { color: Oklch; onChange: (c: Oklch) => void; gamut: TargetGamut }) {
  const hex = oklchToHex(color)
  const [draft, setDraft] = useState<{ source: string; text: string } | null>(null)
  const text = draft && draft.source === hex ? draft.text : hex
  const inGamut = isOklchInGamut(color, gamut)
  const limit = maxChromaInGamut(color.l, color.h, gamut)

  // Bare en bevisst endring lagres. Feltet viser en 8-bits sRGB-versjon av
  // fargen, så å lagre en uendret verdi kunne endret fargen (f.eks. redusert
  // fargestyrken til en P3-farge).
  const commitHex = (value: string) => {
    setDraft(null)
    const parsed = hexToOklch(value, color.h)
    if (parsed && oklchToHex(parsed) !== hex) onChange(parsed)
  }

  return (
    <div className="color-editor">
      <div className="color-row">
        <span className="swatch" style={{ background: oklchCss(color) }} aria-hidden />
        <input
          className="hex-input"
          aria-label="Heksadesimal farge"
          value={text}
          onChange={(e) => setDraft({ source: hex, text: e.target.value })}
          onBlur={(e) => commitHex(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && commitHex((e.target as HTMLInputElement).value)}
        />
        <label className="picker-button" title="Velg med systemets fargevelger">
          <input type="color" value={hex} onChange={(e) => commitHex(e.target.value)} aria-label="Systemets fargevelger" />
          Velg …
        </label>
      </div>
      <Slider
        label="Lyshet (L)"
        value={color.l}
        min={0}
        max={1}
        step={0.005}
        format={(v) => `${Math.round(v * 100)} %`}
        track={steps(9, (t) => ({ ...color, l: t }))}
        onChange={(l) => onChange({ ...color, l })}
      />
      <Slider
        label="Fargestyrke (C)"
        value={color.c}
        min={0}
        max={MAX_CHROMA}
        step={0.002}
        format={(v) => v.toFixed(3).replace('.', ',')}
        track={steps(9, (t) => ({ ...color, c: t * MAX_CHROMA }))}
        onChange={(c) => onChange({ ...color, c })}
      />
      <Slider
        label="Fargetone (H)"
        value={color.h}
        min={0}
        max={360}
        step={1}
        format={(v) => `${Math.round(v)}°`}
        track={steps(13, (t) => ({ ...color, h: t * 360 }))}
        onChange={(h) => onChange({ ...color, h })}
      />
      {!inGamut && (
        <p className="gamut-note">
          Utenfor skjermens fargerom. Vises med fargestyrke {limit.toFixed(3).replace('.', ',')} i stedet; tonen og lysheten beholdes.{' '}
          <button type="button" className="link-button" onClick={() => onChange({ ...color, c: limit })}>
            Bruk den
          </button>
        </p>
      )}
    </div>
  )
}
