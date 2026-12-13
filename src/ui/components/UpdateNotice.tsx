/**
 * Varselet om at en nyere versjon av Slaids er ute (sak #261).
 *
 * «Last inn på nytt» tilbys bare når autosave har lagret alt; ellers sier
 * varselet at knappen kommer når endringene er lagret. Appen laster aldri inn
 * på nytt av seg selv, og knappen kontrollerer lagringen på nytt i det den
 * trykkes, i tilfelle noe er endret siden varselet ble tegnet.
 */

import { appPage, useAppVersion } from '../../state/appVersion'
import { useEditorStore } from '../../state/store'

/** Om varselet skal vises; `Toaster` setter det øverst i bunken. */
export function useUpdateNoticeVisible(): boolean {
  return useAppVersion((state) => state.outdated && !state.dismissed)
}

function everythingSaved(): boolean {
  return useEditorStore.getState().saveStatus === 'saved'
}

export function UpdateNotice() {
  const visible = useUpdateNoticeVisible()
  const dismiss = useAppVersion((state) => state.dismiss)
  const saved = useEditorStore((state) => state.saveStatus === 'saved')
  if (!visible) return null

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
              onClick={() => {
                if (everythingSaved()) appPage.reload()
              }}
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
