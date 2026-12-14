/**
 * The library's actions, bound to the browser's repository.
 *
 * Everything that *decides* lives one layer down — `persistence/library.ts` for
 * a duplication, `domain/commands` for a rename or a move — so this file is the
 * binding and nothing else. An agent reaches the same functions with its own
 * repository; if a rule lived here, that would be a rule the agent does not have.
 */

import { setFolder, setPresentationTitle } from '../domain/commands'
import type { Result } from '../domain/result'
import {
  createFolder as createFolderIn,
  duplicatePresentation as duplicateIn,
  MissingSourceFileError,
  renameFolder as renameFolderIn,
} from '../persistence/library'
import { repository } from '../persistence/activeRepository'
import { RepositoryError } from '../persistence/repository'
import type { Folder, Presentation } from '../domain/types'

/** Deep-copy a presentation, including its files. */
export async function duplicatePresentation(sourceId: string): Promise<Presentation> {
  return duplicateIn(repository, await repository.loadPresentation(sourceId))
}

/**
 * Ta vare på et dokument som ikke kan lagres der det hører hjemme, som en ny
 * presentasjon med egne filer.
 *
 * Brukes når presentasjonen er endret eller slettet et annet sted mens
 * brukeren arbeidet i den (en lagringskonflikt): kopien tas av brukerens egen
 * versjon, ikke av den som er lagret, og den lagrede blir liggende uendret.
 * Samme duplisering som i biblioteket, så filene kopieres og en halvferdig
 * kopi tas bort igjen ved feil.
 *
 * En fil som mangler, er her nesten alltid slettet sammen med en original som
 * er slettet for godt. Bibliotekets råd – fjern filen og prøv igjen – kan ikke
 * følges i en editor som ikke kan lagre, så feilen sier hva som faktisk går.
 */
export async function keepAsCopy(document: Presentation): Promise<Presentation> {
  try {
    return await duplicateIn(repository, document)
  } catch (error) {
    if (error instanceof MissingSourceFileError) {
      throw new RepositoryError(
        `Kopien kan ikke lagres fordi filen «${error.fileName}» er slettet sammen med originalen. Velg «Ikke nå» og kopier ut det du vil ta vare på.`,
        error,
      )
    }
    throw error
  }
}

/**
 * Make a folder from a name somebody typed.
 *
 * The `Result` is passed through rather than flattened to `Folder | null`,
 * because the two refusals need different answers on screen: an empty field is a
 * cancellation and should say nothing, while a name that is too long is a
 * refusal somebody has to be told about — a dialog that closes and does nothing
 * is the worst of the three possible behaviours. Which refusal it was is
 * information this layer has and must not throw away.
 *
 * What counts as a name is not decided here either: that is
 * `persistence/library.ts`, so the folder an agent makes and the folder the
 * sidebar makes are the same kind of row, refused for the same reasons.
 */
export async function createFolder(name: string): Promise<Result<Folder>> {
  return createFolderIn(repository, name)
}

/** Give a folder a new name; refused for the same reasons `createFolder` is. */
export async function renameFolder(folderId: string, name: string): Promise<Result<Folder>> {
  return renameFolderIn(repository, folderId, name)
}

export async function renamePresentation(id: string, title: string): Promise<void> {
  const presentation = await repository.loadPresentation(id)
  const renamed = setPresentationTitle(presentation, title)
  // An empty name is not a rename. The command already says so, and refusing it
  // here as "nothing to do" is what the dialog wants: the field keeps the old
  // name rather than the deck losing it.
  if (!renamed.ok) return
  await repository.savePresentation(renamed.value)
}

export async function movePresentationToFolder(id: string, folderId: string | null): Promise<void> {
  const presentation = await repository.loadPresentation(id)
  const moved = setFolder(presentation, folderId)
  if (!moved.ok) return
  await repository.savePresentation(moved.value)
}

/** Trigger a browser download for a generated file. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  // Give the browser a moment to start the download before releasing the URL.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
