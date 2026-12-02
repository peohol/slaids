/**
 * Innstillingspanelet. Grunninnstillingene ligger åpne; avanserte
 * innstillinger ligger i egne, lukkede seksjoner.
 */

import { useEffect, useRef, useState } from 'react'
import {
  GRID_LIMITS,
  LOOP_DURATION_LIMITS,
  MAX_CHROMA_VARIATION,
  MAX_HUE_VARIATION,
  MAX_LIGHTNESS_VARIATION,
  MAX_SPEED,
  listPresets,
  OVERRIDE_FIELDS,
  nodeVariation,
  overrideKey,
  resetGeometry,
  resetHandles,
  setNodeColor,
  type AnimationSettings,
  type NodeColorOverride,
  type OverrideField,
} from '../../../../src/domain/mesh'
import { ColorEditor } from './ColorEditor'
import { Section, Segmented, Slider, Stepper, Toggle, degrees, percent, speedText } from './controls'
import { FilePanel } from './FilePanel'
import { live } from './live'
import { ASPECTS, useCurrentDocument, useStore } from './store'

const PRESETS = listPresets()

function PresetSection() {
  const mode = useStore((s) => s.mode)
  const setDocument = useStore((s) => s.setDocument)
  const doc = useCurrentDocument()
  return (
    <Section title="Forhåndsinnstillinger">
      <div className="preset-grid">
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`preset${doc.name === preset.name ? ' is-active' : ''}`}
            title={preset.description}
            onClick={() => {
              const next = structuredClone(preset.document)
              setDocument(mode === 'animated' ? next : { ...next, animation: null }, { resetClock: true })
            }}
          >
            {preset.name}
          </button>
        ))}
      </div>
      {mode === 'static' && <p className="field-hint">I statisk modus brukes bare grunnfargene og rutenettet.</p>}
    </Section>
  )
}

function GridSection() {
  const mode = useStore((s) => s.mode)
  const doc = useCurrentDocument()
  const updateMesh = useStore((s) => s.updateMesh)
  const resize = useStore((s) => s.resize)
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const animateStatic = useStore((s) => s.animateStatic)
  const limits = mode === 'animated' ? GRID_LIMITS.animated : GRID_LIMITS.static
  const { mesh } = doc
  return (
    <Section title="Rutenett">
      <div className="stepper-row">
        <Stepper label="Rader" value={mesh.rows} min={limits.min} max={limits.max} onChange={(rows) => resize(rows, mesh.cols)} />
        <Stepper label="Kolonner" value={mesh.cols} min={limits.min} max={limits.max} onChange={(cols) => resize(mesh.rows, cols)} />
      </div>
      <div className="toggle-row">
        <Toggle label="Linjer" checked={view.grid} onChange={(grid) => setView({ grid })} />
        <Toggle label="Punkter" checked={view.nodes} onChange={(nodes) => setView({ nodes })} />
        {mode === 'static' && <Toggle label="Håndtak" checked={view.handles} onChange={(handles) => setView({ handles })} />}
      </div>
      <Toggle
        label="Myk fargeblanding"
        checked={mesh.interpolation === 'smooth'}
        onChange={(smooth) => updateMesh((m) => ({ ...m, interpolation: smooth ? 'smooth' : 'linear' }))}
        hint="Av: fargene blandes rett mellom punktene, som i PDF og SVG. Overgangene mellom rutene kan da synes."
      />
      <div className="button-row">
        <button type="button" onClick={() => updateMesh(resetGeometry)}>
          Rett ut rutenettet
        </button>
        {mode === 'static' && (
          <button type="button" className="primary" onClick={animateStatic}>
            Animer denne …
          </button>
        )}
      </div>
    </Section>
  )
}

function PlaybackSection() {
  const playing = useStore((s) => s.playing)
  const setPlaying = useStore((s) => s.setPlaying)
  const newSeed = useStore((s) => s.newSeed)
  const freezeToStatic = useStore((s) => s.freezeToStatic)
  const doc = useCurrentDocument()
  const [time, setTime] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTime(live.time), 250)
    return () => clearInterval(id)
  }, [])
  return (
    <Section title="Avspilling">
      <div className="button-row">
        <button type="button" className="primary" onClick={() => setPlaying(!playing)} aria-pressed={playing}>
          {playing ? 'Pause' : 'Spill av'}
        </button>
        <button type="button" onClick={newSeed} title="Samme innstillinger, nytt tilfeldig forløp">
          Nytt seed
        </button>
        <button type="button" onClick={() => live.enterFullscreen()}>
          Fullskjerm
        </button>
      </div>
      <div className="button-row">
        <button type="button" onClick={() => live.frame && freezeToStatic(live.frame)} title="Fryser bildet som vises nå og åpner det i statisk modus">
          Frys til statisk
        </button>
        <span className="meta">
          {formatTime(time)} · seed {doc.animation?.seed}
        </span>
      </div>
    </Section>
  )
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

function AnimationSections() {
  const doc = useCurrentDocument()
  const updateAnimation = useStore((s) => s.updateAnimation)
  const animation = doc.animation
  if (!animation) return null
  const motion = (patch: Partial<AnimationSettings['motion']>) => updateAnimation((a) => ({ ...a, motion: { ...a.motion, ...patch } }))
  const color = (patch: Partial<AnimationSettings['color']>) => updateAnimation((a) => ({ ...a, color: { ...a.color, ...patch } }))
  const loop = (patch: Partial<AnimationSettings['loop']>) => updateAnimation((a) => ({ ...a, loop: { ...a.loop, ...patch } }))
  return (
    <>
      <Section title="Bevegelse">
        <Slider label="Vannrett" value={animation.motion.amplitudeX} min={0} max={1} format={percent} onChange={(amplitudeX) => motion({ amplitudeX })} />
        <Slider label="Loddrett" value={animation.motion.amplitudeY} min={0} max={1} format={percent} onChange={(amplitudeY) => motion({ amplitudeY })} />
        <Slider label="Hastighet" value={animation.motion.speed} min={0} max={MAX_SPEED} format={speedText} onChange={(speed) => motion({ speed })} />
        <p className="field-hint">100 % er så langt punktene kan bevege seg uten at rutenettet folder seg.</p>
      </Section>
      <Section title="Farger">
        <Slider label="Fargetone" value={animation.color.hue} min={0} max={MAX_HUE_VARIATION} step={1} format={degrees} onChange={(hue) => color({ hue })} hint="Største avvik fra grunnfargen. ±180° tillater alle toner." />
        <Slider label="Fargestyrke" value={animation.color.chroma} min={0} max={MAX_CHROMA_VARIATION} step={0.002} format={(v) => `±${v.toFixed(3).replace('.', ',')}`} onChange={(chroma) => color({ chroma })} />
        <Slider label="Lyshet" value={animation.color.lightness} min={0} max={MAX_LIGHTNESS_VARIATION} step={0.005} format={(v) => `±${Math.round(v * 100)} %`} onChange={(lightness) => color({ lightness })} />
        <Slider label="Hastighet" value={animation.color.speed} min={0} max={MAX_SPEED} format={speedText} onChange={(speed) => color({ speed })} />
      </Section>
      <Section title="Avansert" open={false}>
        <Slider
          label="Samspill i bevegelsen"
          value={animation.motion.correlation}
          min={0}
          max={1}
          format={percent}
          onChange={(correlation) => motion({ correlation })}
          hint="Høyt: nabopunktene beveger seg i flokk. Lavt: hvert punkt for seg."
        />
        <Slider
          label="Frastøtning"
          value={animation.motion.repulsion}
          min={0}
          max={1}
          format={percent}
          onChange={(repulsion) => motion({ repulsion })}
          hint="Skyver naboer mykt fra hverandre når de kommer nær."
        />
        <Slider label="Samspill i fargene" value={animation.color.correlation} min={0} max={1} format={percent} onChange={(correlation) => color({ correlation })} />
        <Toggle
          label="Sømløs løkke"
          checked={animation.loop.enabled}
          onChange={(enabled) => loop({ enabled })}
          hint="Forløpet gjentar seg nøyaktig, uten skjøt i farge eller bevegelse."
        />
        {animation.loop.enabled && (
          <Slider
            label="Løkkens varighet"
            value={animation.loop.duration}
            min={LOOP_DURATION_LIMITS.min}
            max={120}
            step={1}
            format={(v) => `${v} s`}
            onChange={(duration) => loop({ duration })}
          />
        )}
        <SeedField seed={animation.seed} onChange={(seed) => updateAnimation((a) => ({ ...a, seed }))} />
      </Section>
    </>
  )
}

function SeedField({ seed, onChange }: { seed: number; onChange: (seed: number) => void }) {
  const [draft, setDraft] = useState<{ seed: number; text: string } | null>(null)
  const text = draft && draft.seed === seed ? draft.text : String(seed)
  const commit = (value: string) => {
    const n = Number(value)
    if (Number.isInteger(n) && n >= 0 && n <= 0xffffffff) onChange(n)
    setDraft(null)
  }
  return (
    <div className="field">
      <label className="field-head">
        <span>Seed</span>
        <input
          className="seed-input"
          inputMode="numeric"
          value={text}
          onChange={(e) => setDraft({ seed, text: e.target.value })}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
        />
      </label>
    </div>
  )
}

/** Punktvalg fra panelet: når punkter eller håndtak ligger oppå hverandre i forhåndsvisningen. */
function NodePicker() {
  const selected = useStore((s) => s.selected)
  const select = useStore((s) => s.select)
  const { rows, cols } = useCurrentDocument().mesh
  return (
    <label className="field">
      <span>Punkt</span>
      <select className="node-picker" value={selected ?? ''} onChange={(e) => select(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">Ingen valgt</option>
        {Array.from({ length: rows * cols }, (_, i) => (
          <option key={i} value={i}>{`Rad ${Math.floor(i / cols) + 1}, kolonne ${(i % cols) + 1}`}</option>
        ))}
      </select>
    </label>
  )
}

function SelectedSection() {
  const mode = useStore((s) => s.mode)
  const selected = useStore((s) => s.selected)
  const gamut = useStore((s) => s.gamut)
  const updateMesh = useStore((s) => s.updateMesh)
  const updateAnimation = useStore((s) => s.updateAnimation)
  const doc = useCurrentDocument()
  if (selected === null || selected >= doc.mesh.nodes.length) {
    return (
      <Section title="Valgt punkt">
        <NodePicker />
        <p className="field-hint">Trykk på et punkt i forhåndsvisningen for å endre fargen. Dra punktet for å flytte det{mode === 'static' ? ', og dra håndtakene for å endre krumningen' : ''}.</p>
      </Section>
    )
  }
  const node = doc.mesh.nodes[selected]
  const row = Math.floor(selected / doc.mesh.cols)
  const col = selected % doc.mesh.cols
  const key = overrideKey(row, col)
  const override: NodeColorOverride | undefined = doc.animation?.overrides[key]
  const setOverride = (next: NodeColorOverride | null) =>
    updateAnimation((a) => {
      const overrides = { ...a.overrides }
      const clean = Object.fromEntries(Object.entries(next ?? {}).filter(([, v]) => v !== undefined)) as NodeColorOverride
      if (Object.keys(clean).length > 0) overrides[key] = clean
      else delete overrides[key]
      return { ...a, overrides }
    })
  const variation = doc.animation ? nodeVariation(doc.animation, row, col) : null
  const custom = variation !== null && OVERRIDE_FIELDS.some((field) => !variation.inherited[field])
  // Felter som ikke er overstyrt, viser gradientens verdi (det motoren bruker) og er merket som felles.
  const variationLabel = (label: string, field: OverrideField) => (variation?.inherited[field] ? `${label} (felles)` : label)
  return (
    <Section title="Valgt punkt">
      <NodePicker />
      <ColorEditor key={selected} color={node.color} gamut={gamut} onChange={(c) => updateMesh((m) => setNodeColor(m, selected, c))} />
      {mode === 'static' && (
        <div className="button-row">
          <button type="button" disabled={!node.handles.u && !node.handles.v} onClick={() => updateMesh((m) => resetHandles(m, selected))}>
            Automatiske håndtak
          </button>
          <span className="meta">{node.handles.u || node.handles.v ? 'Håndtakene er justert for hånd.' : 'Håndtakene beregnes automatisk.'}</span>
        </div>
      )}
      {mode === 'animated' && doc.animation && (
        <>
          <Toggle label="Lås fargen" checked={override?.locked ?? false} onChange={(locked) => setOverride({ ...override, locked: locked || undefined })} />
          {!override?.locked && (
            <Toggle
              label="Egen fargevariasjon"
              checked={custom}
              onChange={(on) => setOverride(on ? { ...override, ...variation!.values } : { locked: override?.locked })}
              hint={custom ? 'Verdier merket «felles» følger hele gradienten til du endrer dem.' : undefined}
            />
          )}
          {custom && !override?.locked && (
            <>
              <Slider label={variationLabel('Fargetone', 'hue')} value={variation!.values.hue} min={0} max={MAX_HUE_VARIATION} step={1} format={degrees} onChange={(hue) => setOverride({ ...override, hue })} />
              <Slider label={variationLabel('Fargestyrke', 'chroma')} value={variation!.values.chroma} min={0} max={MAX_CHROMA_VARIATION} step={0.002} format={(v) => `±${v.toFixed(3).replace('.', ',')}`} onChange={(chroma) => setOverride({ ...override, chroma })} />
              <Slider label={variationLabel('Lyshet', 'lightness')} value={variation!.values.lightness} min={0} max={MAX_LIGHTNESS_VARIATION} step={0.005} format={(v) => `±${Math.round(v * 100)} %`} onChange={(lightness) => setOverride({ ...override, lightness })} />
            </>
          )}
        </>
      )}
    </Section>
  )
}

function ViewSection() {
  const aspect = useStore((s) => s.aspect)
  const setAspect = useStore((s) => s.setAspect)
  return (
    <Section title="Visning" open={false}>
      <Segmented label="Sideforhold" options={ASPECTS} value={aspect} onChange={setAspect} />
      <p className="field-hint">Posisjonene er normaliserte, så samme gradient fyller alle sideforhold.</p>
    </Section>
  )
}

export function Panel() {
  const mode = useStore((s) => s.mode)
  const ref = useRef<HTMLElement>(null)
  // Ny modus: panelet starter øverst, der de viktigste innstillingene står.
  useEffect(() => {
    ref.current?.scrollTo({ top: 0 })
  }, [mode])
  return (
    <aside className="panel" aria-label="Innstillinger" ref={ref}>
      {mode === 'animated' && <PlaybackSection />}
      <PresetSection />
      {mode === 'animated' && <AnimationSections />}
      <SelectedSection />
      <GridSection />
      <ViewSection />
      <FilePanel />
    </aside>
  )
}
