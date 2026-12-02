/**
 * Prøveside for gradienteditoren, til den er bygget inn i fargevelgeren
 * (§ 14.1, etappe 3). Åpnes ved å legge `?gradienteditor` til adressen.
 *
 * Gradientene kan ennå ikke lagres i en presentasjon, så her redigeres en
 * gradient som bare finnes på siden: med et valg av hva den fyller (for å
 * prøve proporsjonene) og en egen angrehistorikk som viser at ett drag er
 * ett angresteg. Ingenting lagres. Fjernes i etappe 3.
 */

import { useEffect, useState } from 'react'
import { normalizeGradient, type Gradient } from '../../../domain/gradient'
import { Modal } from '../Modal'
import { GradientEditor } from './GradientEditor'

export const GRADIENT_TRIAL_PARAM = 'gradienteditor'

export function gradientTrialRequested(search: string): boolean {
  return new URLSearchParams(search).has(GRADIENT_TRIAL_PARAM)
}

/** Adressen uten prøven, for når den lukkes. */
export function withoutGradientTrial(href: string): string {
  const url = new URL(href)
  url.searchParams.delete(GRADIENT_TRIAL_PARAM)
  return url.toString()
}

const OBJECTS = [
  { id: 'slide', label: 'Bakgrunn (16:9)', aspect: 16 / 9 },
  { id: 'pill', label: 'Overskriftspille (5:1)', aspect: 5 },
  { id: 'card', label: 'Kort (1:1)', aspect: 1 },
  { id: 'tall', label: 'Høyt kort (9:16)', aspect: 9 / 16 },
] as const

function startingGradient(): Gradient {
  const result = normalizeGradient({
    type: 'linear',
    angle: 135,
    stops: [
      { color: '#0f2a44', start: 0, end: 10 },
      { color: '#1f7a8c', position: 55 },
      { color: '#9fd8cb', start: 90, end: 100 },
    ],
    midpoints: [40, 60],
  })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

export function GradientEditorTrial({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [history, setHistory] = useState<{ past: Gradient[]; present: Gradient; future: Gradient[] }>(() => ({
    past: [],
    present: startingGradient(),
    future: [],
  }))
  const [objectId, setObjectId] = useState<(typeof OBJECTS)[number]['id']>('slide')
  const object = OBJECTS.find((entry) => entry.id === objectId) ?? OBJECTS[0]

  const change = (next: Gradient) =>
    setHistory(({ past, present }) => ({ past: [...past, present], present: next, future: [] }))
  const undo = () =>
    setHistory(({ past, present, future }) =>
      past.length === 0 ? { past, present, future } : { past: past.slice(0, -1), present: past[past.length - 1], future: [present, ...future] },
    )
  const redo = () =>
    setHistory(({ past, present, future }) =>
      future.length === 0 ? { past, present, future } : { past: [...past, present], present: future[0], future: future.slice(1) },
    )

  // Ctrl/Cmd+Z og Ctrl/Cmd+Shift+Z (eller Y) i dialogen, som i editoren – men
  // ikke i et tekstfelt. Fanget først og stoppet, så tastene aldri når noe annet.
  useEffect(() => {
    if (!open) return
    const key = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.target instanceof HTMLInputElement) return
      const letter = event.key.toLowerCase()
      const action = letter === 'z' && !event.shiftKey ? undo : letter === 'y' || letter === 'z' ? redo : null
      if (!action) return
      event.preventDefault()
      event.stopImmediatePropagation()
      action()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [open])

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Gradienteditor (prøve)"
      description="Prøv editoren før den kommer i fargevelgeren. Ingenting lagres."
      width={560}
      testId="gradient-trial"
      footer={
        <div className="gradient-editor__actions">
          <button type="button" className="btn btn--sm" onClick={undo} disabled={history.past.length === 0} data-testid="gradient-trial-undo">
            Angre
          </button>
          <button type="button" className="btn btn--sm" onClick={redo} disabled={history.future.length === 0} data-testid="gradient-trial-redo">
            Gjør om
          </button>
          <span className="hint" data-testid="gradient-trial-steps">{`${history.past.length} angresteg`}</span>
        </div>
      }
    >
      <label className="gradient-number">
        <span className="gradient-number__label">Fyller</span>
        <select
          className="select"
          value={objectId}
          onChange={(event) => setObjectId(event.target.value as typeof objectId)}
          data-testid="gradient-trial-object"
        >
          {OBJECTS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
      <GradientEditor
        value={history.present}
        onChange={change}
        objectAspect={object.aspect}
        objectLabel={object.label}
      />
    </Modal>
  )
}
