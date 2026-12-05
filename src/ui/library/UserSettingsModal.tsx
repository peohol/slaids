import { useState } from 'react'
import type { UserSettings } from '../../domain/userSettings'
import { repository } from '../../persistence/activeRepository'
import { loadUserSettings, saveUserSettings, useUserSettings } from '../../state/userSettings'
import { CitationStyleSelect } from '../components/CitationStyleSelect'
import { Modal } from '../components/Modal'

export function UserSettingsModal({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const stored = useUserSettings()
  const { ownerId, status } = stored
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  /*
   * Valget som lagres nå. Kontrollene viser det med en gang: storen får den nye
   * verdien først når lagringen er ferdig, og fram til da ville en avkrysning
   * hoppet tilbake – klikket så ut til å bli oversett så lenge lagringen varte.
   * Feiler lagringen, viser kontrollene igjen det som faktisk er lagret.
   */
  const [pending, setPending] = useState<Partial<UserSettings>>({})
  const { citationStyle } = { ...stored, ...pending }

  async function changeSettings(patch: Partial<UserSettings>): Promise<void> {
    setSaving(true)
    setSaveError(false)
    setPending(patch)
    try {
      await saveUserSettings(repository, patch)
    } catch {
      setSaveError(true)
    } finally {
      setSaving(false)
      setPending({})
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Brukerinnstillinger"
      description="Standardvalg for presentasjonene dine."
      testId="user-settings-modal"
      width={480}
      footer={
        <button type="button" className="btn" onClick={() => onOpenChange(false)}>
          Lukk
        </button>
      }
    >
      {status === 'error' ? (
        <>
          <p role="alert">Kunne ikke hente brukerinnstillingene.</p>
          <button type="button" className="btn" onClick={() => void loadUserSettings(repository, ownerId)}>
            Prøv igjen
          </button>
        </>
      ) : (
        <>
          <CitationStyleSelect
            label="Referanser"
            value={citationStyle}
            disabled={status !== 'ready' || saving}
            testId="default-citation-style"
            onChange={(style) => void changeSettings({ citationStyle: style })}
          />
          <p className="hint">
            Gjelder nye presentasjoner. Hver presentasjon kan endre valget i referansevinduet.
          </p>
        </>
      )}
      {saveError && <p role="alert">Kunne ikke lagre innstillingen. Prøv igjen.</p>}
    </Modal>
  )
}
