/**
 * Filene i presentasjonen: hva de veier, hvilke som er i bruk, og opprydding.
 *
 * Oversikten leser dokumentet editoren har, så den er alltid oppdatert – også
 * rett etter en sletting, når det lagrede dokumentet er tatt inn igjen. Hva som
 * er i bruk, avgjør `assetStorageOverview`, som bygger på den samme regelen
 * serveren sjekker på nytt før den sletter (`usedAssetIds`). Størrelsene er
 * referansenes egne; ingen fil lastes ned for å vise dem.
 *
 * Ingenting slettes uten et eget, bekreftet steg. Bekreftelsen viser nøyaktig
 * hvilke filer som går, og det er de filene – ikke en ny liste – som sendes.
 */

import { useMemo, useState } from 'react'
import { assetStorageOverview } from '../../domain/commands'
import { presentationByteSize } from '../../domain/presentation'
import type { AssetRef } from '../../domain/types'
import type { CleanupOutcome } from '../../state/fileCleanup'
import { useEditorStore } from '../../state/store'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { formatBytes, formatPixels } from '../format'
import {
  CleanupResult,
  IrreversibleNote,
  UnusedFileList,
  deleteUnusedFilesInEditor,
  plural,
  sizeWithout,
} from './UnusedFiles'

type Phase =
  | { kind: 'overview' }
  | { kind: 'confirm'; files: AssetRef[] }
  | { kind: 'deleting'; files: AssetRef[] }

export function FilesModal({
  onOpenChange,
  save,
}: {
  onOpenChange: (open: boolean) => void
  /** Lagre det editoren har. `true` når alt er lagret. */
  save: () => Promise<boolean>
}) {
  const presentation = useEditorStore((state) => state.presentation)
  const overview = useMemo(() => (presentation ? assetStorageOverview(presentation) : null), [presentation])
  const [phase, setPhase] = useState<Phase>({ kind: 'overview' })
  const [onlyUnused, setOnlyUnused] = useState(false)
  const [outcome, setOutcome] = useState<CleanupOutcome | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!presentation || !overview) return null
  const busy = phase.kind === 'deleting'
  const unusedCount = overview.unused.length
  const shown = onlyUnused ? overview.files.filter((file) => !file.used) : overview.files

  const remove = async (files: AssetRef[]): Promise<void> => {
    setPhase({ kind: 'deleting', files })
    setError(null)
    try {
      setOutcome(await deleteUnusedFilesInEditor(presentation.id, files, save))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Filene kunne ikke slettes.')
    }
    setPhase({ kind: 'overview' })
  }

  const confirming = phase.kind === 'confirm' || phase.kind === 'deleting' ? phase.files : null

  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open && busy) return
        onOpenChange(open)
      }}
      title={confirming ? 'Slett ubrukte filer' : 'Filer i presentasjonen'}
      description={
        confirming
          ? undefined
          : 'Bildene og logoene presentasjonen har lagret. En fil som ikke vises noe sted, kan slettes for å spare plass.'
      }
      testId="files-modal"
      width={600}
      footer={
        confirming ? (
          <>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => setPhase({ kind: 'overview' })}
              data-testid="files-cancel-delete"
            >
              Tilbake
            </button>
            <button
              type="button"
              className="btn btn--danger"
              disabled={busy}
              onClick={() => void remove(confirming)}
              data-testid="files-confirm-delete"
            >
              <Icon name="trash" size={15} />{' '}
              {busy ? 'Sletter …' : `Slett ${plural(confirming.length, 'fil', 'filer')}`}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={() => onOpenChange(false)} data-testid="files-close">
              Lukk
            </button>
            {unusedCount > 0 && (
              <button
                type="button"
                className="btn"
                onClick={() => setPhase({ kind: 'confirm', files: overview.unused })}
                data-testid="files-delete-unused"
              >
                <Icon name="trash" size={15} /> Slett ubrukte filer
              </button>
            )}
          </>
        )
      }
    >
      {confirming ? (
        <>
          <p>
            {plural(confirming.length, 'ubrukt fil', 'ubrukte filer')} slettes. Ingen av dem vises på slidene, i
            sandkassen eller som logo.
          </p>
          <dl className="optimize-summary" data-testid="files-confirm-summary">
            <dt>Frigjøres</dt>
            <dd>
              <strong data-testid="files-confirm-freed">
                {formatBytes(confirming.reduce((sum, file) => sum + file.byteSize, 0))}
              </strong>
            </dd>
            <dt>Presentasjonen etterpå</dt>
            <dd>
              <strong data-testid="files-confirm-after">{formatBytes(sizeWithout(presentation, confirming))}</strong>{' '}
              <span className="hint">(nå {formatBytes(presentationByteSize(presentation))})</span>
            </dd>
          </dl>
          <UnusedFileList files={confirming} />
          <IrreversibleNote />
        </>
      ) : (
        <>
          {outcome && (
            <div className="optimize-outcome files-outcome" data-testid="files-outcome">
              <CleanupResult outcome={outcome} />
            </div>
          )}
          {error && (
            <p className="error-text" data-testid="files-error">
              {error}
            </p>
          )}
          <dl className="optimize-summary" data-testid="files-summary">
            <dt>Alle filer</dt>
            <dd>
              <strong data-testid="files-total">{formatBytes(overview.totalBytes)}</strong>{' '}
              <span className="hint">({plural(overview.files.length, 'fil', 'filer')})</span>
            </dd>
            <dt>I bruk</dt>
            <dd>
              <strong data-testid="files-used">{formatBytes(overview.usedBytes)}</strong>{' '}
              <span className="hint">({plural(overview.files.length - unusedCount, 'fil', 'filer')})</span>
            </dd>
            <dt>Ikke i bruk</dt>
            <dd>
              <strong data-testid="files-unused">{formatBytes(overview.unusedBytes)}</strong>{' '}
              <span className="hint">({plural(unusedCount, 'fil', 'filer')})</span>
            </dd>
          </dl>
          {overview.files.length > 0 && (
            <label className="user-settings-option">
              <input
                type="checkbox"
                checked={onlyUnused}
                disabled={unusedCount === 0 && !onlyUnused}
                onChange={(event) => setOnlyUnused(event.currentTarget.checked)}
                data-testid="files-only-unused"
              />
              Vis bare filer som ikke er i bruk
            </label>
          )}
          {overview.files.length === 0 ? (
            <p className="hint">Presentasjonen har ingen filer.</p>
          ) : shown.length === 0 ? (
            <p className="hint" data-testid="files-none-unused">
              Alle filene er i bruk.
            </p>
          ) : (
            <ul className="files-list" data-testid="files-list">
              {shown.map(({ ref, used }) => (
                <li
                  key={ref.id}
                  className="files-list__item"
                  data-asset-id={ref.id}
                  data-unused={used ? undefined : 'true'}
                  data-testid="files-item"
                >
                  <span className="files-list__name">{ref.name}</span>
                  <span className="files-list__meta">
                    {ref.isVector ? 'SVG' : formatPixels(ref.width, ref.height)}
                  </span>
                  <span className="files-list__size">{formatBytes(ref.byteSize)}</span>
                  {!used && (
                    <span className="files-list__tag" title="Filen vises ikke noe sted i presentasjonen">
                      Ikke i bruk
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Modal>
  )
}
