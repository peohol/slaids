/**
 * Hva seeren får vite når en video ikke kan spilles (§ 26.1, 1A.3 og 1B).
 *
 * Avspillingsverten oversetter leverandørens egne feil til en felles årsak
 * (`PlayerErrorReason` i `src/video/protocol.ts`); her blir årsaken en
 * forståelig norsk setning med leverandørens navn. Ingen av dem ber seeren
 * endre nettleserens sikkerhets- eller personverninnstillinger.
 */

import type { VideoProvider } from '../../domain/types'
import { VIDEO_PROVIDER_LABELS } from '../../domain/video'
import type { PlayerErrorReason } from '../../video/protocol'

/** Når API-klienten ikke kunne lastes i det hele tatt. */
export function playerUnavailableMessage(provider: VideoProvider): string {
  const name = VIDEO_PROVIDER_LABELS[provider]
  return `${name}-spilleren kunne ikke lastes. Kanskje er du uten nett, eller ${name} er blokkert her.`
}

export const AUTOPLAY_BLOCKED_MESSAGE =
  'Nettleseren stoppet automatisk avspilling. Trykk på avspillingsknappen i videoen.'

export const TOO_SMALL_MESSAGE = 'Videoen har ikke plass til å spilles av her.'

export function playerErrorMessage(reason: PlayerErrorReason, provider: VideoProvider): string {
  const name = VIDEO_PROVIDER_LABELS[provider]
  switch (reason) {
    case 'invalid':
      return `${name} godtok ikke videoreferansen.`
    case 'unsupported':
      return 'Videoen kan ikke spilles av i denne nettleseren.'
    case 'not-found':
      return 'Videoen finnes ikke lenger, eller den er privat.'
    case 'embed-blocked':
      // Leverandøren gir den samme beskjeden når eieren har slått av eller
      // begrenset innebygging, og når den selv stopper avspillingen her (f.eks.
      // robotvern i et nettverk), så meldingen skylder ikke på noen av dem.
      return `${name} tillater ikke at videoen spilles av her. Eieren kan ha slått av eller begrenset innebygging, eller ${name} kan ha stoppet avspillingen. Prøv «Åpne i ${name}».`
    case 'no-referrer':
      return `${name} avviste avspillingen fordi den ikke fikk vite hvor videoen vises fra.`
    case 'password':
      return `Videoen er beskyttet med passord. Prøv «Åpne i ${name}».`
    case 'unknown':
      return 'Videoen kunne ikke spilles av.'
  }
}
