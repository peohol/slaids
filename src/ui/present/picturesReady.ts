/**
 * Når bildene på en nettopp tegnet side kan vises uten å dukke opp etterpå.
 *
 * Et bilde kommer i to steg: først finnes adressen (`useAssetUrl`), og inntil da
 * står en plassholder merket `ASSET_PENDING` der; så lastes og dekodes filen.
 * `decode()` venter på begge deler av det siste.
 */

import { ASSET_PENDING_ATTRIBUTE } from '../../state/assetSource'

/**
 * Kall `ready` når alle bildene under `root` er klare, eller senest etter
 * `maxWaitMs`. Uten bilder kalles den med en gang, før funksjonen returnerer.
 * Returnerer en funksjon som avbryter ventingen.
 */
export function whenPicturesReady(root: Element | null, maxWaitMs: number, ready: () => void): () => void {
  let done = false
  const stop = () => {
    done = true
    observer.disconnect()
    window.clearTimeout(deadline)
  }
  const finish = () => {
    if (done) return
    stop()
    ready()
  }
  const check = () => {
    if (done || root?.querySelector(`[${ASSET_PENDING_ATTRIBUTE}]`)) return
    const pictures = [...(root?.querySelectorAll('img') ?? [])]
    if (pictures.length === 0) return finish()
    observer.disconnect()
    // Et bilde som ikke kan vises, er like klart som det blir.
    void Promise.allSettled(pictures.map((picture) => picture.decode?.())).then(finish)
  }
  const observer = new MutationObserver(check)
  const deadline = window.setTimeout(finish, maxWaitMs)
  if (root) observer.observe(root, { subtree: true, childList: true })
  check()
  return stop
}
