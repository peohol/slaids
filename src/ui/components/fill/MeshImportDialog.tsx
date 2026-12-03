/**
 * Import av en mesh-gradient (§ 14.2, etappe 2): en definisjon i prototypens
 * JSON-format, limt inn eller valgt som fil. Den kontrolleres som alt annet
 * som kommer utenfra (`meshFillFromDocument`), og det som ikke holder, får en
 * forklaring i stedet for å bli brukt. Det som holder, gis til eieren med
 * definisjonens navn, som foreslås når den lagres i biblioteket.
 *
 * En fil leses i bakgrunnen, og bare det siste brukeren gjorde, gjelder: et
 * svar fra en fil som er erstattet av en nyere fil eller ny tekst, eller som
 * kommer etter at dialogen er lukket, brukes aldri.
 */

import { useEffect, useRef, useState } from 'react'
import { meshFillFromDocument, type MeshFill } from '../../../domain/meshFill'
import { Modal } from '../Modal'

export interface MeshImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImport: (fill: MeshFill, name: string) => void
}

/** Største fil som leses: rikelig for et 6 × 6-rutenett med animasjon. */
const MAX_FILE_BYTES = 1_000_000

export function MeshImportDialog({ open, onOpenChange, onImport }: MeshImportDialogProps) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  // Hver handling får et nummer; et svar som kommer tilbake, gjelder bare om det fortsatt er det siste.
  const request = useRef(0)
  const newRequest = () => ++request.current
  // Lukket dialog: ingen svar gjelder lenger.
  useEffect(() => {
    if (!open) request.current += 1
  }, [open])
  useEffect(
    () => () => {
      request.current += 1
    },
    [],
  )

  const apply = (source: string) => {
    newRequest()
    const result = meshFillFromDocument(source)
    if (!result.ok) {
      setError(result.message)
      return
    }
    setError(null)
    onImport(result.value, result.name)
  }

  const read = async (file: File) => {
    const at = newRequest()
    if (file.size > MAX_FILE_BYTES) {
      setError('Filen er for stor til å være en gradientdefinisjon.')
      return
    }
    let content: string
    try {
      content = await file.text()
    } catch {
      if (request.current === at) setError('Filen kunne ikke leses.')
      return
    }
    if (request.current !== at) return
    setText(content)
    apply(content)
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Importer mesh-gradient"
      description="Lim inn en definisjon som JSON, eller velg en fil."
      width={560}
      testId="mesh-import-dialog"
      footer={
        <>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            Avbryt
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!text.trim()}
            onClick={() => apply(text)}
            data-testid="mesh-import-submit"
          >
            Bruk
          </button>
        </>
      }
    >
      <div className="mesh-import">
        <label className="field">
          <span>Definisjonen</span>
          <textarea
            className="input mesh-import__text"
            value={text}
            spellCheck={false}
            rows={10}
            placeholder='{ "version": 1, "mesh": … }'
            onChange={(event) => {
              newRequest()
              setText(event.target.value)
              setError(null)
            }}
            data-testid="mesh-import-text"
          />
        </label>
        <button type="button" className="btn btn--sm mesh-import__file" onClick={() => fileInput.current?.click()} data-testid="mesh-import-choose">
          Velg fil …
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void read(file)
          }}
          data-testid="mesh-import-file"
        />
        {error && (
          <p className="error-text" role="alert" data-testid="mesh-import-error">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
