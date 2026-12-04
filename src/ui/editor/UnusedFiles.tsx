/**
 * Bitene filoversikten og bildeoptimaliseringen deler om ubrukte filer: listen
 * over hva som slettes, advarselen om at det ikke kan angres, og selve
 * slettingen. Begge dialogene viser altså det samme og kaller den samme
 * opprydningen (`state/fileCleanup.ts`), med serverens nye kontroll.
 */

import { presentationByteSize } from '../../domain/presentation'
import type { AssetRef, Presentation } from '../../domain/types'
import { deleteUnusedFiles, withoutFiles, type CleanupOutcome } from '../../state/fileCleanup'
import { useEditorStore } from '../../state/store'
import { formatBytes } from '../format'

/**
 * En endring i lagringen i ord: «X mindre», «X mer» eller «uendret». Positiv
 * betyr at det ble mindre – samme fortegn som `savedBytes` og `freedBytes`.
 */
export function storageChangeText(saved: number): string {
  if (saved > 0) return `${formatBytes(saved)} mindre`
  if (saved < 0) return `${formatBytes(-saved)} mer`
  return 'uendret'
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** Presentasjonens størrelse slik biblioteket viser den, uten disse filene. */
export function sizeWithout(presentation: Presentation, files: readonly AssetRef[]): number {
  return presentationByteSize(withoutFiles(presentation, files.map((file) => file.id)))
}

/** Filene som slettes, med navn og størrelse. */
export function UnusedFileList({ files }: { files: readonly AssetRef[] }) {
  return (
    <ul className="files-list files-list--compact" data-testid="unused-files-list">
      {files.map((file) => (
        <li key={file.id} className="files-list__item" data-asset-id={file.id}>
          <span className="files-list__name">{file.name}</span>
          <span className="files-list__size">{formatBytes(file.byteSize)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Det brukeren må vite før noe slettes. */
export function IrreversibleNote() {
  return (
    <p className="optimize-warning" data-testid="unused-files-warning">
      Slettingen kan ikke angres. Filene fjernes for godt fra lagringen, og angrehistorikken nullstilles.
      Filer som tas i bruk igjen før slettingen skjer, blir stående.
    </p>
  )
}

/** Slett disse filene for presentasjonen som er åpen, og ta det lagrede resultatet inn i editoren. */
export function deleteUnusedFilesInEditor(
  presentationId: string,
  files: readonly AssetRef[],
  save: () => Promise<boolean>,
): Promise<CleanupOutcome> {
  return deleteUnusedFiles({
    presentationId,
    assetIds: files.map((file) => file.id),
    save,
    adopt: (stored) => useEditorStore.getState().replaceDocument(stored),
  })
}

/** Hva opprydningen faktisk gjorde, i én eller to setninger. */
export function CleanupResult({ outcome }: { outcome: CleanupOutcome }) {
  // Slettet betyr at bytene er borte fra lagringen. En fil som bare ble tatt ut
  // av presentasjonen, telles for seg.
  const erased = outcome.deleted.length - outcome.orphaned
  return (
    <>
      <p data-testid="unused-files-result">
        {erased === 0
          ? 'Ingen filer ble slettet.'
          : `${plural(erased, 'ubrukt fil', 'ubrukte filer')} ble slettet. ${formatBytes(outcome.freedBytes)} ble frigjort.`}
      </p>
      {outcome.keptInUse.length > 0 && (
        <p className="hint" data-testid="unused-files-kept">
          {plural(outcome.keptInUse.length, 'fil', 'filer')} ble tatt i bruk i mellomtiden og er beholdt.
        </p>
      )}
      {outcome.notFound.length > 0 && (
        <p className="hint" data-testid="unused-files-gone">
          {plural(outcome.notFound.length, 'fil', 'filer')} var allerede borte fra presentasjonen, trolig etter et
          tidligere forsøk.
        </p>
      )}
      {outcome.orphaned > 0 && (
        <p className="hint" data-testid="unused-files-orphaned">
          {plural(outcome.orphaned, 'fil', 'filer')} er fjernet fra presentasjonen, men lagringen fikk ikke slettet
          selve dataene. De teller ikke lenger med i presentasjonens størrelse.
        </p>
      )}
    </>
  )
}
