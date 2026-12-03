/**
 * Fargevelgeren for et fyll (§ 14.1, etappe 3): «Standard / Ensfarget /
 * Gradient».
 *
 * Den som bare vil ha en farge, møter paletten slik den alltid har vært; en
 * gradient velges fra biblioteket eller lages under «Gradient», og redigeres i
 * den felles editoren. Er gradientene ikke slått på, er velgeren bare
 * paletten – nøyaktig som før.
 */

import { useEffect, useRef, useState } from 'react'
import { fillCss, isGradientFill, meshFillsEnabled, sameFill, type Fill, type GradientFill } from '../../../domain/fill'
import { startingMesh } from '../../../domain/meshEdit'
import {
  BUILT_IN_GRADIENTS,
  builtInMeshGradients,
  startingGradient,
  suggestedGradientName,
  type LibraryGradient,
} from '../../../domain/gradientLibrary'
import { ensureGradientLibrary, useGradientLibrary } from '../../../state/gradientLibrary'
import { ColorSwatchGrid } from '../ColorPicker'
import { Icon } from '../Icon'
import { ContrastNote } from './ContrastNote'
import { GradientDialog } from './GradientDialog'
import { GradientLibraryDialog } from './GradientLibraryDialog'
import { GradientSwatches } from './GradientSwatches'
import { MeshImportDialog } from './MeshImportDialog'
import { afterEdit, observed, originFor, originOf, type FillOrigin } from './fillOrigin'

export type FillMode = 'standard' | 'solid' | 'gradient'

const MODE_LABELS: Record<FillMode, string> = {
  standard: 'Standard',
  solid: 'Ensfarget',
  gradient: 'Gradient',
}

/**
 * A value that follows something else until somebody picks a colour.
 *
 * The heading pill is the case this exists for: with no colour of its own it
 * takes the deck's, so the picker needs a choice that means *no* choice — and
 * shows which colour that currently resolves to, since it is not a fixed one.
 */
export interface InheritedColor {
  /** What "standard" paints with right now — a colour or a gradient. */
  color: Fill
  label: string
  /** True when nothing has been picked, so the default is in force. */
  active: boolean
  onSelect: () => void
}

export interface FillPickerProps {
  /**
   * Hva som fylles, som en nøkkel: «inndeling s1, bakgrunn». Velgeren begynner
   * på nytt for et annet mål – valgt fane, åpen editor og hvilken gradient i
   * biblioteket fyllet kom fra følger aldri med til et annet fyll.
   */
  target: string
  /** Fyllet som er i bruk – også det arvede, når «Standard» er valget. */
  value: Fill
  onSelect: (fill: Fill) => void
  /** Utkastet mens en gradient dras i editoren, og `null` når det er over: vises, men lagres ikke. */
  onPreview?: (fill: Fill | null) => void
  inherited?: InheritedColor
  /** Bredde/høyde for det som fylles, når editoren åpnes. Standard 16:9. */
  objectAspect?: () => number
  /** Hva som fylles, i editorens overskrift og for skjermlesere. */
  objectLabel?: string
  /** Forklaringen ved for lav kontrast, når det som fylles ikke er en vanlig flate med tekst på. */
  contrastWarning?: string
}

export function FillPicker(props: FillPickerProps) {
  return <FillModes key={props.target} {...props} />
}

function FillModes({
  value,
  onSelect,
  onPreview,
  inherited,
  objectAspect,
  objectLabel = 'Fyllet',
  contrastWarning,
}: FillPickerProps) {
  const own = inherited?.active ? null : value
  const inForce: FillMode = own === null ? 'standard' : isGradientFill(own) ? 'gradient' : 'solid'
  // Et valg av fane som ikke er brukt ennå, gjelder til fyllet endres – av
  // hva som helst: et valg her, angre, kontekstmenyen. Også når det senere
  // endres tilbake: fanen viser da det som gjelder.
  const [viewing, setViewing] = useState<FillMode | null>(null)
  const [seen, setSeen] = useState<Fill | null>(own)
  if (!sameFill(seen, own)) {
    setSeen(own)
    setViewing(null)
  }
  const mode = viewing ?? inForce
  const [editing, setEditing] = useState(false)
  const [aspect, setAspect] = useState(16 / 9)
  const [managing, setManaging] = useState(false)
  const [importing, setImporting] = useState(false)
  // Den egne gradienten fyllet kom fra, så endringer kan lagres tilbake i den (`fillOrigin.ts`).
  const [origin, setOrigin] = useState<FillOrigin | null>(null)
  // En importert definisjon, med navnet som id: forslaget når den lagres i
  // biblioteket. Den følges som opphavet, så navnet gjelder bare så lenge
  // fyllet kommer fra importen – ikke et annet fyll som velges senere.
  const [imported, setImported] = useState<FillOrigin | null>(null)
  // Hvert nytt fyllobjekt i dokumentet – også med lik verdi – sies fra om til opphavene.
  const [lastObserved, setLastObserved] = useState(own)
  if (lastObserved !== own) {
    setLastObserved(own)
    setOrigin((before) => observed(before, own))
    setImported((before) => observed(before, own))
  }
  const suggestedName = originFor(imported) ?? ''
  const saved = useGradientLibrary((state) => state.saved)
  const originId = originFor(origin)
  const originEntry = originId === null ? null : (saved.find((entry) => entry.id === originId) ?? null)
  // Fyllet slik det står nå, og hvor mange ganger det er endret eller valgt
  // her, for et svar som kommer etter at noe av det kan ha skjedd.
  const current = useRef(own)
  const revision = useRef(0)
  useEffect(() => {
    current.current = own
  })
  useEffect(() => {
    revision.current += 1
  }, [own])

  useEffect(() => ensureGradientLibrary(), [])

  const openEditor = () => {
    setAspect(objectAspect?.() ?? 16 / 9)
    setEditing(true)
  }

  const choose = (entry: LibraryGradient) => {
    revision.current += 1
    setOrigin(originOf(entry.id, entry.gradient, own))
    // Det som alt gjelder, velges ikke på nytt: ingen endring, intet angresteg.
    if (own === null || !sameFill(own, entry.gradient)) onSelect(entry.gradient)
    // Men valget er gjort: et importert navn gjelder ikke lenger, heller ikke
    // når gradienten har nøyaktig samme definisjon. Et annet fyll sier fra om
    // seg selv (`observed`), så angre kan legge det importerte tilbake.
    else setImported(null)
  }

  /** Et nytt fyll som ikke kommer fra biblioteket, åpnet i editoren; `name` er en importert definisjons. */
  const startWith = (fill: GradientFill, name = '') => {
    revision.current += 1
    setOrigin(null)
    const suggestion = suggestedGradientName(name)
    setImported(suggestion ? originOf(suggestion, fill, own) : null)
    onSelect(fill)
    openEditor()
  }

  const modes: FillMode[] = inherited ? ['standard', 'solid', 'gradient'] : ['solid', 'gradient']

  return (
    <div
      className="fill-picker"
      data-testid="fill-picker"
      data-dialog-open={editing || managing || importing ? '' : undefined}
    >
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
              } else setViewing(entry)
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
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => startWith(startingGradient(value))}
                data-testid="fill-gradient-new"
              >
                <Icon name="plus" /> Ny gradient
              </button>
            )}
          </div>
          <ContrastNote fill={own !== null && isGradientFill(own) ? own : null} text={contrastWarning} />
          <h4 className="fill-picker__heading">Innebygde</h4>
          <GradientSwatches entries={BUILT_IN_GRADIENTS} value={own} label="Innebygde gradienter" onSelect={choose} />
          {meshFillsEnabled() && (
            <>
              <div className="fill-picker__heading-row">
                <h4 className="fill-picker__heading">Mesh</h4>
                <div className="fill-picker__heading-actions">
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    onClick={() => startWith(startingMesh(value))}
                    data-testid="fill-mesh-new"
                  >
                    <Icon name="plus" size={14} /> Ny
                  </button>
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    onClick={() => setImporting(true)}
                    data-testid="fill-mesh-import"
                  >
                    <Icon name="upload" size={14} /> Importer …
                  </button>
                </div>
              </div>
              <GradientSwatches
                entries={builtInMeshGradients()}
                value={own}
                label="Innebygde mesh-gradienter"
                onSelect={choose}
              />
            </>
          )}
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
            onChange={(gradient: GradientFill) => {
              revision.current += 1
              setOrigin((before) => afterEdit(before, gradient))
              setImported((before) => afterEdit(before, gradient))
              onSelect(gradient)
            }}
            onPreview={onPreview}
            contrastWarning={contrastWarning}
            objectAspect={aspect}
            objectLabel={objectLabel}
            origin={originEntry}
            suggestedName={suggestedName}
            // En lagring som svarer etter at fyllet er endret eller valgt på
            // nytt – også til noe med lik verdi – gjør ikke den lagrede
            // gradienten til opphavet for det som gjelder da.
            beginSave={() => {
              const at = revision.current
              return (entry) => {
                if (revision.current === at) setOrigin(originOf(entry.id, entry.gradient, current.current))
              }
            }}
          />
        )}
        {managing && <GradientLibraryDialog open onOpenChange={setManaging} />}
        {importing && (
          <MeshImportDialog
            open
            onOpenChange={setImporting}
            onImport={(fill, name) => {
              setImporting(false)
              startWith(fill, name)
            }}
          />
        )}
      </div>
    </div>
  )
}

/** Omtrent proporsjonene til en overskriftspille, når den ikke kan måles. */
export const PILL_ASPECT = 5

/** Bredde/høyde for et element på skjermen, eller `fallback` når det ikke er der. */
export function elementAspect(element: Element | null, fallback = 16 / 9): number {
  const box = element?.getBoundingClientRect()
  return box && box.width > 0 && box.height > 0 ? box.width / box.height : fallback
}

/**
 * Proporsjonene til objektet, målt når editoren åpnes: det første av
 * `selectors` som er på skjermen – eller `fallback` når ingen er det. Ethvert
 * eksemplar av objektet har de samme proporsjonene, også miniatyren; den
 * første er den som ses best.
 */
export function measuredAspect(selectors: string | readonly string[], fallback = 16 / 9): () => number {
  const candidates = typeof selectors === 'string' ? [selectors] : selectors
  return () => {
    for (const selector of candidates) {
      const aspect = elementAspect(document.querySelector(selector), 0)
      if (aspect > 0) return aspect
    }
    return fallback
  }
}

/** Tittelpillen på inndelingen som vises på scenen. */
export const SECTION_PILL_ON_STAGE = '[data-testid="stage-slide"] [data-section-line="title"]'

/** Tittelpillen på inndelingen `slideId` i filmstripen. */
export function sectionPillInStrip(slideId: string): string {
  return `[data-testid="filmstrip-item"][data-slide-id="${CSS.escape(slideId)}"] [data-section-line="title"]`
}
