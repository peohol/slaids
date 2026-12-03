/**
 * Gradienteditoren slik fargevelgeren åpner den (§ 14.1, etappe 3): den felles
 * editoren for fyllet som velges – lineær og radiær i gradienteditoren, mesh i
 * mesh-editoren (§ 14.2) –, kontrastmerket, og lagring i brukerens eget
 * bibliotek. En mesh-gradient kan også lastes ned og kopieres som JSON i
 * prototypens format.
 *
 * Hver ferdige endring går rett til eieren (`onChange`), som gjør den til ett
 * angresteg i presentasjonen – dialogen har ingen egen historikk, og Ctrl+Z
 * angrer i dokumentet også her.
 */

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { isMeshFill, sameFill, type GradientFill } from '../../../domain/fill'
import { GRADIENT_NAME_MAX, type SavedGradient } from '../../../domain/gradientLibrary'
import { meshFillFileName, meshFillJson, type MeshFill } from '../../../domain/meshFill'
import { saveNewGradient, updateSavedGradient } from '../../../state/gradientLibrary'
import { downloadBlob } from '../../../state/libraryActions'
import { useEditorStore } from '../../../state/store'
import { notify } from '../../../state/toast'
import { GradientEditor } from '../gradient/GradientEditor'
import { Icon } from '../Icon'
import { MeshEditor } from '../mesh/MeshEditor'
import { Modal } from '../Modal'
import { ContrastNote } from './ContrastNote'

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export interface GradientDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  value: GradientFill
  onChange: (gradient: GradientFill) => void
  /**
   * Utkastet under et drag, og `null` når det er over – også når dialogen
   * lukkes midt i et. En mesh-gradients utkast tegnes bare i editoren.
   */
  onPreview?: (gradient: GradientFill | null) => void
  /** Bredde/høyde for det som fylles. */
  objectAspect: number
  /** Hva som fylles: «Bakgrunnen», «Kortet» … */
  objectLabel: string
  /** Forklaringen ved for lav kontrast, når den ikke er den vanlige. */
  contrastWarning?: string
  /** Den egne gradienten i biblioteket som fyllet ble valgt fra, om noen. */
  origin: SavedGradient | null
  /**
   * En lagring i biblioteket begynner. Det som kommer tilbake, får den lagrede
   * gradienten, ny eller endret, når lageret har svart – med mindre dialogen
   * er lukket innen da. Eieren avgjør selv om svaret ennå gjelder.
   */
  beginSave: () => (entry: SavedGradient) => void
  /** Navnet fyllet har uten å være lagret (en importert definisjons eget): forslaget ved lagring og navnet ved eksport. */
  suggestedName?: string
}

export function GradientDialog({
  open,
  onOpenChange,
  value,
  onChange,
  onPreview,
  objectAspect,
  objectLabel,
  contrastWarning,
  origin,
  beginSave,
  suggestedName = '',
}: GradientDialogProps) {
  // Et utkast overlever aldri dialogen: lukkes den midt i et drag, er det borte.
  const previewRef = useRef(onPreview)
  useEffect(() => {
    previewRef.current = onPreview
  })
  useEffect(() => () => previewRef.current?.(null), [])
  const [naming, setNaming] = useState<string | null>(null)
  // Angre og gjør om i presentasjonen avbryter et drag i editoren.
  const historyRequests = useEditorStore((state) => state.historyRequests)
  const [pending, setPending] = useState(false)

  // En lagring som svarer etter at dialogen er lukket, gjelder ikke lenger det
  // som redigeres der: biblioteket har den, men den blir ikke noe opphav.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const run = async (save: () => Promise<SavedGradient>, done: (entry: SavedGradient) => string) => {
    setPending(true)
    const saved = beginSave()
    try {
      const entry = await save()
      notify.success(done(entry))
      if (!mounted.current) return
      saved(entry)
      setNaming(null)
    } catch (error) {
      notify.error(errorText(error, 'Gradienten kunne ikke lagres i biblioteket.'))
    } finally {
      if (mounted.current) setPending(false)
    }
  }

  const saveNew = (event: FormEvent) => {
    event.preventDefault()
    if (naming === null || !naming.trim() || pending) return
    void run(
      () => saveNewGradient(naming, value),
      (entry) => `«${entry.name}» er lagret i biblioteket.`,
    )
  }

  const changed = origin !== null && !sameFill(origin.gradient, value)
  const mesh = isMeshFill(value)

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={mesh ? 'Mesh-gradient' : 'Gradient'}
      description={`${objectLabel}. Hver endring kan angres med Ctrl+Z.`}
      width={mesh ? 960 : 560}
      // Mesh-flaten er arbeidsflaten: ved siden av innstillingene der det er plass.
      previewPlacement={mesh ? 'side' : 'top'}
      testId="gradient-dialog"
      footer={
        <button type="button" className="btn btn--primary" onClick={() => onOpenChange(false)} data-testid="gradient-dialog-done">
          Ferdig
        </button>
      }
    >
      {mesh ? (
        <MeshEditor
          value={value}
          onChange={onChange}
          objectAspect={objectAspect}
          objectLabel={objectLabel}
          interruptions={historyRequests}
        />
      ) : (
        <GradientEditor
          value={value}
          onChange={onChange}
          onPreview={onPreview}
          objectAspect={objectAspect}
          objectLabel={objectLabel}
          interruptions={historyRequests}
        />
      )}
      <ContrastNote fill={value} text={contrastWarning} />
      <section className="gradient-dialog__library" aria-label="Biblioteket">
        {naming === null ? (
          <div className="gradient-editor__actions">
            <button type="button" className="btn btn--sm" onClick={() => setNaming(suggestedName)} data-testid="gradient-save-new">
              Lagre i biblioteket …
            </button>
            {changed && (
              <button
                type="button"
                className="btn btn--sm"
                disabled={pending}
                data-testid="gradient-save-origin"
                onClick={() =>
                  void run(
                    () => updateSavedGradient(origin, { gradient: value }),
                    (entry) => `Endringene er lagret i «${entry.name}».`,
                  )
                }
              >
                {`Lagre i «${origin.name}»`}
              </button>
            )}
            {mesh && <MeshJsonActions fill={value} name={origin?.name ?? (suggestedName || 'Mesh-gradient')} />}
          </div>
        ) : (
          <form className="gradient-dialog__name" onSubmit={saveNew} data-testid="gradient-save-form">
            <label className="field">
              <span>Navn i biblioteket</span>
              <input
                className="input"
                value={naming}
                maxLength={GRADIENT_NAME_MAX}
                autoFocus
                onChange={(event) => setNaming(event.target.value)}
                data-testid="gradient-save-name"
              />
            </label>
            <div className="gradient-editor__actions">
              <button type="button" className="btn btn--sm" onClick={() => setNaming(null)}>
                Avbryt
              </button>
              <button
                type="submit"
                className="btn btn--sm btn--primary"
                disabled={!naming.trim() || pending}
                data-testid="gradient-save-submit"
              >
                Lagre
              </button>
            </div>
          </form>
        )}
      </section>
    </Modal>
  )
}

/** Last ned eller kopier definisjonen som JSON, i prototypens format. */
function MeshJsonActions({ fill, name }: { fill: MeshFill; name: string }) {
  const json = () => meshFillJson(fill, name)
  return (
    <>
      <button
        type="button"
        className="btn btn--sm"
        onClick={() => downloadBlob(new Blob([json()], { type: 'application/json' }), meshFillFileName(name))}
        data-testid="mesh-export-file"
      >
        <Icon name="download" size={14} /> Last ned JSON
      </button>
      <button
        type="button"
        className="btn btn--sm"
        onClick={() =>
          void navigator.clipboard
            .writeText(json())
            .then(() => notify.success('Definisjonen er kopiert som JSON.'))
            .catch(() => notify.error('Definisjonen kunne ikke kopieres. Last den ned i stedet.'))
        }
        data-testid="mesh-export-copy"
      >
        <Icon name="copy" size={14} /> Kopier JSON
      </button>
    </>
  )
}
