/**
 * Tilbudet om å gjenopprette endringer som ikke ble lagret sist presentasjonen
 * var åpen (nødkopien, `state/recovery.ts`).
 *
 * Bare for en kopi som bygger på det som er lagret nå. Valget må tas før det
 * redigeres videre, fordi neste lagring erstatter kopien. Derfor lukkes
 * dialogen bare med et av de to valgene, aldri med Escape eller et klikk
 * utenfor: å forkaste noens arbeid skal være et uttrykkelig valg.
 */

import { Modal } from '../components/Modal'
import type { RecoveryCopy } from '../../persistence/recoveryCopy'

function describeTime(iso: string): string {
  const time = new Date(iso)
  return Number.isNaN(time.getTime())
    ? 'et tidligere tidspunkt'
    : time.toLocaleString('nb-NO', { dateStyle: 'long', timeStyle: 'short' })
}

export function RecoveryCopyDialog({
  copy,
  onRestore,
  onDiscard,
}: {
  copy: RecoveryCopy
  onRestore: () => void
  onDiscard: () => void
}) {
  return (
    <Modal
      open
      onOpenChange={() => undefined}
      holdEscape
      title="Ulagrede endringer funnet"
      testId="recovery-copy-dialog"
      width={480}
      footer={
        <>
          <button type="button" className="btn" onClick={onDiscard} data-testid="recovery-copy-discard">
            Forkast endringene
          </button>
          <button
            type="button"
            className="btn btn--primary"
            // Det trygge valget har fokus, så Enter aldri forkaster noe.
            autoFocus
            onClick={onRestore}
            data-testid="recovery-copy-restore"
          >
            Gjenopprett endringene
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>
        Endringene du gjorde i «{copy.document.title}» {describeTime(copy.writtenAt)} ble ikke lagret,
        for eksempel fordi innloggingen gikk ut eller nettet falt bort. De er tatt vare på i denne
        nettleseren. Gjenopprett dem for å fortsette der du slapp. Forkaster du dem, kan de ikke
        hentes tilbake.
      </p>
    </Modal>
  )
}
