/**
 * Prøvesiden: én ekte slide (`SlideView`) med kort i alle tre kortstiler over
 * en statisk eller animert mesh-gradient eller et kontrastmønster, og
 * kontroller for kortenes og korttitlenes dekkevne og uskarphet.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../../src/domain/constants'
import { fillCss, type Fill } from '../../../src/domain/fill'
import { meshFillFromDocument } from '../../../src/domain/meshFill'
import { defaultStaticDocument } from '../../../src/domain/mesh/presets'
import { defaultTheme } from '../../../src/domain/presentation'
import { SURFACE_BLUR_RANGE, type SurfaceEffect } from '../../../src/domain/surfaceEffect'
import { AssetSourceProvider, type AssetUrlSource } from '../../../src/state/assetSource'
import { SlideRenderProvider, type SlideRenderValue } from '../../../src/ui/slide/SlideRenderContext'
import { SlideView } from '../../../src/ui/slide/SlideView'
import { MeshAnimator } from './animator'
import { measureFrames, type FrameStats } from './meter'
import {
  ALIGNS,
  BACKGROUNDS,
  CARD_STYLES,
  KINDS,
  LAB_IMAGE_ASSET,
  LAYOUTS,
  buildSlide,
  readSettings,
  writeSettings,
  type BackgroundKind,
  type LabSettings,
} from './scene'

const BACKGROUND_NAMES: Record<BackgroundKind, string> = {
  pattern: 'Kontrastmønster',
  mesh: 'Statisk mesh',
  'mesh-animated': 'Animert mesh',
  color: 'Ensfarget',
}
const STYLE_NAMES = { joined: 'Sammenhengende', tab: 'Fane', floating: 'Svevende' }
const LAYOUT_NAMES = { grid: 'Rutenett', chain: 'Dyp kjede' }
const ALIGN_NAMES = { center: 'Midtstilt', left: 'Venstre', right: 'Høyre', mixed: 'Vekslende' }
const KIND_NAMES = { mixed: 'Blandet', titled: 'Med tittel', untitled: 'Uten tittel', image: 'Med tittel og bilde' }
const CARD_COUNTS = [1, 4, 12, 24, 48]

/** Gjennomsiktig: sliden tegner da ingen egen bakgrunn, og prøvesidens lag bak den synes. */
const TRANSPARENT = '#00000000'

/**
 * Et skarpt mønster som avslører feil sampling: striper og ruter i full
 * kontrast, så det synes straks om filteret henter piksler fra feil sted.
 */
const PATTERN = [
  'linear-gradient(90deg, #e4572e 0 25%, #29335c 25% 50%, #f3a712 50% 75%, #669bbc 75%)',
  'repeating-linear-gradient(45deg, #0000 0 18px, #000 18px 22px)',
].reverse().join(', ')

const staticMesh = (() => {
  const result = meshFillFromDocument(defaultStaticDocument())
  return result.ok ? result.value : null
})()

/** Et «fotografi» med skarpe detaljer, laget her så prøvesiden ikke trenger filer. */
const labImage = (() => {
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 640
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  const sky = ctx.createLinearGradient(0, 0, 0, 640)
  sky.addColorStop(0, '#0b3d91')
  sky.addColorStop(1, '#f6ae2d')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 960, 640)
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff' : '#111111'
    ctx.fillRect(i * 40, 420, 20, 220)
  }
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 72px sans-serif'
  ctx.fillText('Skarpt bilde', 60, 200)
  return canvas.toDataURL('image/png')
})()

const imageSource: AssetUrlSource = {
  id: 'lab',
  resolve: (id) => Promise.resolve(id === LAB_IMAGE_ASSET ? { url: labImage } : null),
  resolveSync: (id) => (id === LAB_IMAGE_ASSET ? labImage : null),
}

declare global {
  interface Window {
    __lab?: {
      measure(ms: number): Promise<FrameStats>
      /** Sliden tegnet som i «Bilde-PDF» (html-to-image), som PNG-adresse. */
      rasterize(): Promise<string>
      animator: string
      settings: LabSettings
    }
  }
}

/** Som eksporten i `src/ui/export/presentationPdf.tsx`: html-to-image på sliden, dobbel oppløsning. */
async function rasterize(): Promise<string> {
  const { toCanvas } = await import('html-to-image')
  const slide = document.querySelector<HTMLElement>('.slide')
  if (!slide) throw new Error('Ingen slide.')
  const canvas = await toCanvas(slide, { width: SLIDE_WIDTH, height: SLIDE_HEIGHT, pixelRatio: 1 })
  return canvas.toDataURL('image/png')
}

function slideBackground(kind: BackgroundKind): Fill {
  if (kind === 'mesh' && staticMesh) return staticMesh
  // En annen farge enn kortenes tittelfarge (aksenten), så en fane som synes gjennom innholdet, avsløres.
  if (kind === 'color') return '#C8642A'
  return TRANSPARENT
}

/** Skalaen som får sliden til å fylle `box`, eller `fixed` når den er gitt. */
function useFitScale(box: HTMLElement | null, fixed: number): number {
  const [fitted, setFitted] = useState(0.5)
  useLayoutEffect(() => {
    if (fixed || !box) return
    const update = () => setFitted(Math.min(box.clientWidth / SLIDE_WIDTH, box.clientHeight / SLIDE_HEIGHT))
    const observer = new ResizeObserver(update)
    observer.observe(box)
    return () => observer.disconnect()
  }, [box, fixed])
  return fixed || fitted
}

function EffectControls({
  label,
  effect,
  onChange,
}: {
  label: string
  effect: SurfaceEffect
  onChange: (effect: SurfaceEffect) => void
}) {
  return (
    <fieldset className="lab-group">
      <legend>{label}</legend>
      <label>
        Opasitet <output>{Math.round(effect.opacity * 100)} %</output>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(effect.opacity * 100)}
          onChange={(e) => onChange({ ...effect, opacity: Number(e.target.value) / 100 })}
        />
        <input
          type="number"
          min={0}
          max={100}
          value={Math.round(effect.opacity * 100)}
          aria-label={`${label}: opasitet i prosent`}
          onChange={(e) => onChange({ ...effect, opacity: Math.min(100, Math.max(0, Number(e.target.value))) / 100 })}
        />
      </label>
      <label>
        Uskarphet <output>{effect.blur} px</output>
        <input
          type="range"
          min={SURFACE_BLUR_RANGE.min}
          max={80}
          step={1}
          value={effect.blur}
          onChange={(e) => onChange({ ...effect, blur: Number(e.target.value) })}
        />
        <input
          type="number"
          min={0}
          max={80}
          value={effect.blur}
          aria-label={`${label}: uskarphet i px`}
          onChange={(e) => onChange({ ...effect, blur: Math.min(80, Math.max(0, Number(e.target.value))) })}
        />
      </label>
    </fieldset>
  )
}

function Choice<T extends string | number>({
  label,
  value,
  options,
  names,
  onChange,
}: {
  label: string
  value: T
  options: readonly T[]
  names?: Partial<Record<T, string>>
  onChange: (value: T) => void
}) {
  return (
    <label className="lab-choice">
      {label}
      <select value={String(value)} onChange={(e) => onChange(options.find((o) => String(o) === e.target.value) ?? value)}>
        {options.map((option) => (
          <option key={String(option)} value={String(option)}>
            {names?.[option] ?? String(option)}
          </option>
        ))}
      </select>
    </label>
  )
}

export function Lab() {
  const [settings, setSettings] = useState<LabSettings>(() => readSettings(window.location.search))
  const [stageBox, setStageBox] = useState<HTMLElement | null>(null)
  const scale = useFitScale(stageBox, settings.scale)
  const slideHost = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const animator = useMemo(() => new MeshAnimator(), [])
  const [fps, setFps] = useState<FrameStats | null>(null)

  const update = (change: Partial<LabSettings>) => setSettings((current) => ({ ...current, ...change }))

  useEffect(() => {
    window.history.replaceState(null, '', writeSettings(settings))
    window.__lab = { measure: measureFrames, rasterize, animator: animator.kind, settings }
  }, [settings, animator])

  const slide = useMemo(() => buildSlide(settings), [settings])
  const value = useMemo<SlideRenderValue>(() => {
    // Effektene er temaets (§ 14.3), slik appen gir dem; prøvesiden tillater bare større verdier.
    const theme = { ...defaultTheme(), titledCardStyle: settings.style, cardEffects: { ...defaultTheme().cardEffects, ...settings.effects } }
    return {
      theme,
      numbering: new Map(),
      sectionColors: new Map([[slide.id, { background: slideBackground(settings.background), accent: '#3D5A80' }]]),
      progress: new Map(),
      logo: null,
      isStatic: true,
    }
  }, [settings, slide.id])

  // Den animerte bakgrunnen: ett lerret bak sliden.
  useEffect(() => {
    const host = backdrop.current
    if (settings.background !== 'mesh-animated' || !host) return
    return animator.mount(host)
  }, [settings.background, animator])

  // Animerte kortfyll: et lerret i fyllet til hvert kort uten tittel. En
  // gjennomsiktig flate har fyllet i sitt fyllag; en heldekkende har det som
  // sin egen bakgrunn, så lerretet legges da bak innholdet i selve kortet. En
  // flate uten fyllag (0 % dekkevne) har ikke noe synlig fyll å animere.
  useEffect(() => {
    const host = slideHost.current
    if (!settings.animatedCards || !host) return
    const detach = [...host.querySelectorAll<HTMLElement>('[data-content-kind="untitled-card"]')].flatMap((card) => {
      const layered = card.classList.contains('surface--layered')
      const target = layered ? card.querySelector<HTMLElement>(':scope > .surface-layer--fill') : card
      if (!target) return []
      const canvas = document.createElement('canvas')
      canvas.className = layered ? 'lab-fill-canvas' : 'lab-fill-canvas lab-fill-canvas--under'
      if (!layered) card.classList.add('lab-fill-host')
      target.prepend(canvas)
      const stop = animator.attach(canvas)
      return [
        () => {
          stop()
          canvas.remove()
          card.classList.remove('lab-fill-host')
        },
      ]
    })
    return () => detach.forEach((stop) => stop())
  }, [settings.animatedCards, slide, value, animator])

  // Bildefrekvensen i panelet, hvert andre sekund.
  useEffect(() => {
    if (settings.bare) return
    let alive = true
    const loop = async () => {
      while (alive) {
        const stats = await measureFrames(2000)
        if (alive) setFps(stats)
      }
    }
    void loop()
    return () => {
      alive = false
    }
  }, [settings.bare])

  // Mønsteret tegnes av sliden selv, så det også kommer med i eksportene.
  const patternStyle = settings.background === 'pattern' ? <style>{`.lab-pattern .slide { background: ${PATTERN} !important; }`}</style> : null

  const stageStyle: CSSProperties = {
    width: SLIDE_WIDTH,
    height: SLIDE_HEIGHT,
    transform: `scale(${scale})`,
  }

  return (
    <div className={settings.bare ? 'lab lab--bare' : 'lab'}>
      {patternStyle}
      {!settings.bare && (
        <aside className="lab-panel">
          <h1>Gjennomsiktige kort</h1>
          <p className="lab-note">Prøveside for § 14.3, etappe 1. Tegnet med Slaids' egen slidetegner.</p>
          <Choice label="Bakgrunn" value={settings.background} options={BACKGROUNDS} names={BACKGROUND_NAMES} onChange={(background) => update({ background })} />
          <Choice label="Kortstil" value={settings.style} options={CARD_STYLES} names={STYLE_NAMES} onChange={(style) => update({ style })} />
          <Choice label="Antall kort" value={settings.cards} options={CARD_COUNTS} onChange={(cards) => update({ cards })} />
          <Choice label="Oppsett" value={settings.layout} options={LAYOUTS} names={LAYOUT_NAMES} onChange={(layout) => update({ layout })} />
          <Choice label="Korttyper" value={settings.kinds} options={KINDS} names={KIND_NAMES} onChange={(kinds) => update({ kinds })} />
          <Choice label="Titteljustering" value={settings.align} options={ALIGNS} names={ALIGN_NAMES} onChange={(align) => update({ align })} />
          <label className="lab-check">
            <input type="checkbox" checked={settings.wideTitles} onChange={(e) => update({ wideTitles: e.target.checked })} />
            Lange korttitler
          </label>
          <EffectControls label="Kortbakgrunn" effect={settings.effects.card} onChange={(card) => update({ effects: { ...settings.effects, card } })} />
          <EffectControls
            label="Korttittelbakgrunn"
            effect={settings.effects.cardTitle}
            onChange={(cardTitle) => update({ effects: { ...settings.effects, cardTitle } })}
          />
          <label className="lab-check">
            <input type="checkbox" checked={settings.long} onChange={(e) => update({ long: e.target.checked })} />
            Lang tekst (forminskede soner)
          </label>
          <label className="lab-check">
            <input type="checkbox" checked={settings.animatedCards} onChange={(e) => update({ animatedCards: e.target.checked })} />
            Animert mesh også i kortene uten tittel
          </label>
          <p className="lab-fps" aria-live="polite">
            {fps ? `${fps.fps.toFixed(0)} bilder/s · 95 % under ${fps.p95Ms.toFixed(0)} ms` : 'Måler …'}
            <br />
            <small>Tegner mesh med {animator.kind === 'webgl' ? 'GPU (WebGL)' : animator.kind === 'software' ? 'programvare' : '–'}</small>
          </p>
        </aside>
      )}
      <main className="lab-stage" ref={setStageBox}>
        <div className="lab-slide" style={{ width: SLIDE_WIDTH * scale, height: SLIDE_HEIGHT * scale }}>
          <div className="lab-scaled" style={stageStyle}>
            <div
              ref={backdrop}
              className="lab-backdrop"
              style={{ background: settings.background === 'pattern' ? PATTERN : fillCss(slideBackground(settings.background)) }}
            />
            <div ref={slideHost} className={settings.background === 'pattern' ? 'lab-pattern' : undefined}>
              <AssetSourceProvider value={imageSource}>
                <SlideRenderProvider value={value}>
                  <SlideView slide={slide} />
                </SlideRenderProvider>
              </AssetSourceProvider>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
