/**
 * Brukerens egne gradienter: gi nytt navn og slett (§ 14.1). Å endre selve
 * gradienten gjøres i editoren – velg den, endre den, og «Lagre i …».
 *
 * Presentasjoner som alt har brukt en gradient, endres ikke av noe her: de
 * har sin egen kopi.
 */

import { useState } from 'react'
import { fillCss } from '../../../domain/fill'
import { GRADIENT_NAME_MAX, type SavedGradient } from '../../../domain/gradientLibrary'
import { deleteSavedGradient, updateSavedGradient, useGradientLibrary } from '../../../state/gradientLibrary'
import { notify } from '../../../state/toast'
import { ConfirmDialog } from '../ConfirmDialog'
import { Icon } from '../Icon'
import { Modal } from '../Modal'
import { errorText } from './GradientDialog'

export function GradientLibraryDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const saved = useGradientLibrary((state) => state.saved)
  const [deleting, setDeleting] = useState<SavedGradient | null>(null)

  const remove = async (entry: SavedGradient) => {
    setDeleting(null)
    try {
      await deleteSavedGradient(entry)
      notify.info(`«${entry.name}» er slettet fra biblioteket.`)
    } catch (error) {
      notify.error(errorText(error, 'Gradienten kunne ikke slettes.'))
    }
  }

  return (
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title="Mine gradienter"
        description="Presentasjoner som bruker en gradient herfra, har sin egen kopi og endres ikke."
        width={440}
        testId="gradient-library-dialog"
        footer={
          <button type="button" className="btn btn--primary" onClick={() => onOpenChange(false)}>
            Ferdig
          </button>
        }
      >
        {saved.length === 0 ? (
          <p className="hint">Du har ingen egne gradienter ennå.</p>
        ) : (
          <ul className="gradient-library">
            {saved.map((entry) => (
              <li key={entry.id} className="gradient-library__row" data-gradient-id={entry.id}>
                <span className="gradient-library__swatch" style={{ background: fillCss(entry.gradient) }} />
                <NameField entry={entry} />
                <button
                  type="button"
                  className="btn btn--sm btn--icon"
                  aria-label={`Slett «${entry.name}»`}
                  title="Slett"
                  onClick={() => setDeleting(entry)}
                  data-testid="gradient-library-delete"
                >
                  <Icon name="trash" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
      <ConfirmDialog
        open={deleting !== null}
        title="Slette gradienten?"
        message={`«${deleting?.name ?? ''}» slettes fra biblioteket ditt. Presentasjoner som bruker den, beholder den.`}
        onConfirm={() => deleting && void remove(deleting)}
        onCancel={() => setDeleting(null)}
      />
    </>
  )
}

/** Navnet, som lagres når feltet forlates eller Enter trykkes. */
function NameField({ entry }: { entry: SavedGradient }) {
  const [draft, setDraft] = useState<string | null>(null)

  const commit = async () => {
    if (draft === null) return
    setDraft(null)
    if (draft.trim() === entry.name) return
    try {
      await updateSavedGradient(entry, { name: draft })
    } catch (error) {
      notify.error(errorText(error, 'Navnet kunne ikke lagres.'))
    }
  }

  return (
    <input
      className="input gradient-library__name"
      aria-label="Navn"
      value={draft ?? entry.name}
      maxLength={GRADIENT_NAME_MAX}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          void commit()
        }
      }}
      data-testid="gradient-library-name"
    />
  )
}
