/**
 * Valget når en presentasjon ikke kan lagres fordi den er endret eller slettet
 * et annet sted (en annen fane, en annen enhet eller en agent).
 *
 * Det finnes bare to trygge veier ut, og ingen av dem skriver over den andre
 * versjonen: å ta vare på egne endringer som en ny presentasjon, eller å åpne
 * den som er lagret nå. Dialogen kan derfor ikke lukkes uten et valg – en
 * lukket dialog ville etterlatt en editor som ikke kan lagre.
 *
 * Komponenten vet ingenting om hvor endringene kommer fra. Editoren bruker den
 * når autosave får en konflikt, og en nødkopi som ikke bygger på den lagrede
 * versjonen, kan bruke den på samme måte.
 */

import { useState } from 'react'
import { Modal } from '../components/Modal'

export interface SaveConflictDialogProps {
  open: boolean
  /** Tittelen på presentasjonen endringene gjelder. */
  title: string
  /** Lagre endringene som en kopi og gå videre med den. Kaster ved feil. */
  onKeepCopy: () => Promise<void>
  /** Forkast endringene og åpne den lagrede versjonen. Kaster ved feil. */
  onOpenLatest: () => Promise<void>
}

export function SaveConflictDialog({ open, title, onKeepCopy, onOpenLatest }: SaveConflictDialogProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const choose = (action: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    action()
      .catch((failure: unknown) => {
        setError(failure instanceof Error ? failure.message : 'Noe gikk galt. Prøv igjen.')
      })
      .finally(() => setBusy(false))
  }

  return (
    <Modal
      open={open}
      // Lukkes bare ved et av valgene; se kommentaren øverst.
      onOpenChange={() => {}}
      holdEscape
      title="Presentasjonen er endret et annet sted"
      testId="save-conflict-dialog"
      width={560}
      footer={
        <>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => choose(onOpenLatest)}
            data-testid="save-conflict-open-latest"
          >
            Åpne nyeste versjon
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() => choose(onKeepCopy)}
            data-testid="save-conflict-keep-copy"
          >
            Behold mine endringer som kopi
          </button>
        </>
      }
    >
      <p style={{ margin: '0 0 0.75em' }}>
        «{title}» er endret eller slettet et annet sted – i en annen fane, på en annen enhet eller av en
        agent – etter at du åpnet den. Endringene dine er ikke lagret, og de skrives ikke over den andre
        versjonen.
      </p>
      <ul style={{ margin: 0, paddingLeft: '1.2em' }}>
        <li>
          <strong>Behold mine endringer som kopi:</strong> endringene dine lagres som en ny presentasjon og
          åpnes. Den andre versjonen blir liggende uendret.
        </li>
        <li>
          <strong>Åpne nyeste versjon:</strong> viser versjonen som er lagret nå. Endringene du har gjort
          siden forrige lagring, forkastes.
        </li>
      </ul>
      {error && (
        <p className="error-text" role="alert" data-testid="save-conflict-error">
          {error}
        </p>
      )}
    </Modal>
  )
}
