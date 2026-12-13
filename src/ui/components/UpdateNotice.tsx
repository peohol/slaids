/**
 * Varselet om at en nyere versjon av Slaids er ute (sak #261).
 *
 * «Last inn på nytt» tilbys bare når autosave har lagret alt; ellers sier
 * varselet at knappen kommer når endringene er lagret. Appen laster aldri inn
 * på nytt av seg selv. Trykket er et lagringspunkt som å gå ut av editoren
 * (`leaveWhenSaved`): et angre-trinn som venter på sin side, og en endring
 * gjort siden varselet ble tegnet, lagres først, og siden lastes bare inn på
 * nytt når det har lyktes.
 */

import { useState } from 'react'
import { appPage, useAppVersion } from '../../state/appVersion'
import { activeAutosave, leaveWhenSaved } from '../../state/autosave'
import { useEditorStore } from '../../state/store'

/** Om varselet skal vises; `Toaster` setter det øverst i bunken. */
export function useUpdateNoticeVisible(): boolean {
  return useAppVersion((state) => state.outdated && !state.dismissed)
}

export function UpdateNotice() {
  const visible = useUpdateNoticeVisible()
  const dismiss = useAppVersion((state) => state.dismiss)
  const saved = useEditorStore((state) => state.saveStatus === 'saved')
  const [reloading, setReloading] = useState(false)
  if (!visible) return null

  const reload = (): void => {
    if (reloading) return
    setReloading(true)
    void leaveWhenSaved(activeAutosave(), appPage.reload).then((stored) => {
      // Lagringen feilet: feilen står allerede på skjermen, og varselet sier
      // nå at endringene ikke er lagret.
      if (!stored) setReloading(false)
    })
  }

  return (
    <div className="toast toast--info update-notice" data-testid="update-notice">
      <div className="update-notice__body">
        <strong>Slaids er oppdatert.</strong>{' '}
        {saved
          ? 'Last inn siden på nytt for å få den nyeste versjonen. Alt er lagret.'
          : 'Du kan laste inn siden på nytt når endringene dine er lagret.'}
        <div className="update-notice__actions">
          {saved && (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={reload}
              disabled={reloading}
            >
              Last inn på nytt
            </button>
          )}
          <button type="button" className="btn btn--ghost btn--sm" onClick={dismiss}>
            Senere
          </button>
        </div>
      </div>
    </div>
  )
}
