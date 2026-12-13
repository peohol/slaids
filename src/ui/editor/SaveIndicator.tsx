/** Om arbeidet er lagret, vist der presentasjonens tittel står. */

import { useEditorStore, type SaveStatus } from '../../state/store'

const SAVE_LABELS: Record<SaveStatus, string> = {
  saved: 'Lagret',
  saving: 'Lagrer …',
  dirty: 'Ulagrede endringer',
  error: 'Lagring feilet',
  conflict: 'Endret et annet sted',
}

/**
 * Whether the work is safe, in one element.
 *
 * Ett element for begge verktøylinjene – ved tittelen på stor skjerm, i
 * topplinjen på kompakt – fordi det er det testene venter på før de laster
 * siden på nytt. To av dem ville vært to svar.
 */
export function SaveIndicator({ short = false }: { short?: boolean }) {
  const saveStatus = useEditorStore((state) => state.saveStatus)
  const label = SAVE_LABELS[saveStatus]
  return (
    <span data-testid="save-status" data-state={saveStatus} title={label}>
      {short ? SHORT_SAVE_LABELS[saveStatus] : label}
    </span>
  )
}

/** The same states where there is only room for a word. */
const SHORT_SAVE_LABELS: Record<SaveStatus, string> = {
  saved: 'Lagret',
  saving: 'Lagrer …',
  dirty: 'Ulagret',
  error: 'Feil',
  conflict: 'Konflikt',
}
