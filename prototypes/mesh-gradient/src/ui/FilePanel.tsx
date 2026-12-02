/**
 * Lagring og eksport: navn, lokal lagring, JSON (fil og utklippstavle) og PNG.
 */

import { useRef, useState } from 'react'
import { GRID_LIMITS, MAX_NAME_LENGTH, parseDocument, serializeDocument, type MeshGradientDocument } from '../../../../src/domain/mesh'
import { exportPng, MAX_PNG_PIXELS } from '../../../../src/ui/mesh'
import { Section } from './controls'
import { copyText, downloadBlob, downloadText, fileName, readFile } from './files'
import { live } from './live'
import { deleteSaved, listSaved, loadSaved, saveGradient, type SavedGradient } from './storage'
import { ASPECTS, useCurrentDocument, useStore, type Mode } from './store'

/** Største side i PNG-eksporten (16K); det samlede antallet piksler har sin egen grense. */
const MAX_PNG_SIDE = 16384
const MAX_PNG_MEGAPIXELS = Math.floor(MAX_PNG_PIXELS / 1e6)

export function FilePanel() {
  const doc = useCurrentDocument()
  const mode = useStore((s) => s.mode)
  const aspect = useStore((s) => s.aspect)
  const rename = useStore((s) => s.rename)
  const notify = useStore((s) => s.notify)
  const [saved, setSaved] = useState<SavedGradient[]>(() => listSaved())
  const [pngWidth, setPngWidth] = useState(1920)
  const [pngHeight, setPngHeight] = useState(1080)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  /** Åpner en definisjon i riktig modus (animert eller statisk). */
  const open = (next: MeshGradientDocument) => {
    const target: Mode = next.animation ? 'animated' : 'static'
    if (target === 'animated' && (next.mesh.rows > GRID_LIMITS.animated.max || next.mesh.cols > GRID_LIMITS.animated.max)) {
      notify('Animerte gradienter kan ha høyst 3 × 3 punkter.', 'error')
      return
    }
    useStore.setState((s) => ({ mode: target, selected: null, clockEpoch: s.clockEpoch + 1, docs: { ...s.docs, [target]: next } }))
    notify(`«${next.name}» er åpnet i ${target === 'animated' ? 'animert' : 'statisk'} modus.`)
  }

  const importText = (text: string) => {
    const result = parseDocument(text)
    if (result.ok) open(result.document)
    else notify(result.error, 'error')
  }

  const matchAspect = () => {
    const ratio = ASPECTS.find((a) => a.id === aspect)?.ratio
    if (ratio) setPngHeight(Math.round(pngWidth / ratio))
  }

  const savePng = async () => {
    const frame = live.frame
    if (!frame) return
    setBusy(true)
    try {
      downloadBlob(await exportPng(frame, pngWidth, pngHeight), fileName(doc.name, 'png'))
    } catch (error) {
      notify(`PNG-eksporten feilet: ${(error as Error).message}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const tooLarge = pngWidth * pngHeight > MAX_PNG_PIXELS
  const size = (value: string) => Math.max(16, Math.min(MAX_PNG_SIDE, Math.round(Number(value) || 0)))

  return (
    <Section title="Lagre og eksportere">
      <div className="field">
        <label className="field-head" htmlFor="doc-name">
          <span>Navn</span>
        </label>
        <input id="doc-name" className="text-input" value={doc.name} onChange={(e) => rename(e.target.value)} maxLength={MAX_NAME_LENGTH} />
      </div>
      <div className="button-row">
        <button
          type="button"
          className="primary"
          onClick={() => {
            const result = saveGradient(doc)
            if (!result.ok) return notify(result.error, 'error')
            setSaved(listSaved())
            const kind = doc.animation ? 'animerte' : 'statiske'
            notify(
              result.replaced
                ? `Den lagrede ${kind} «${doc.name}» er erstattet.`
                : `Den ${kind} «${doc.name}» er lagret i denne nettleseren.`,
            )
          }}
        >
          Lagre i nettleseren
        </button>
      </div>
      {saved.length > 0 && (
        <ul className="saved-list">
          {saved.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                className="saved-open"
                onClick={() => {
                  const result = loadSaved(entry)
                  if (result.ok) open(result.document)
                  else notify(result.error, 'error')
                }}
              >
                <span>{entry.name}</span>
                <small>{entry.animated ? 'animert' : 'statisk'} · {new Date(entry.savedAt).toLocaleString('nb-NO', { dateStyle: 'short', timeStyle: 'short' })}</small>
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Slett ${entry.name}`}
                onClick={() => {
                  deleteSaved(entry.id)
                  setSaved(listSaved())
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <h3 className="subhead">Definisjon (JSON)</h3>
      <div className="button-row">
        <button type="button" onClick={() => downloadText(serializeDocument(doc), fileName(doc.name, 'json'))}>
          Last ned
        </button>
        <button type="button" onClick={() => fileRef.current?.click()}>
          Åpne fil …
        </button>
        <button
          type="button"
          onClick={async () => notify((await copyText(serializeDocument(doc))) ? 'Definisjonen er kopiert.' : 'Kunne ikke kopiere.', 'info')}
        >
          Kopier
        </button>
        <button
          type="button"
          onClick={async () => {
            try {
              importText(await navigator.clipboard.readText())
            } catch {
              notify('Nettleseren tillot ikke å lese utklippstavlen. Bruk «Åpne fil …» i stedet.', 'error')
            }
          }}
        >
          Lim inn
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) importText(await readFile(file))
          }}
        />
      </div>

      <h3 className="subhead">Bilde (PNG)</h3>
      <div className="png-row">
        <label>
          <span>Bredde</span>
          <input type="number" min={16} max={MAX_PNG_SIDE} value={pngWidth} onChange={(e) => setPngWidth(size(e.target.value))} />
        </label>
        <span aria-hidden>×</span>
        <label>
          <span>Høyde</span>
          <input type="number" min={16} max={MAX_PNG_SIDE} value={pngHeight} onChange={(e) => setPngHeight(size(e.target.value))} />
        </label>
        <button type="button" className="link-button" onClick={matchAspect} disabled={aspect === 'fill'}>
          Som visningen
        </button>
      </div>
      <div className="button-row">
        <button type="button" className="primary" disabled={busy || tooLarge} onClick={() => void savePng()}>
          {busy ? 'Lager PNG …' : 'Last ned PNG'}
        </button>
        {tooLarge ? (
          <span className="meta">For stort: høyst {MAX_PNG_MEGAPIXELS} millioner piksler, for eksempel 8192 × 8192.</span>
        ) : (
          mode === 'animated' && <span className="meta">Bildet som vises akkurat nå.</span>
        )}
      </div>
    </Section>
  )
}
