/**
 * Hva seeren får vite når en video ikke kan spilles (§ 26.1, 1A.3).
 *
 * YouTubes feilkoder (developers.google.com/youtube/iframe_api_reference#onError)
 * oversatt til forståelige norske setninger. Ingen av dem ber seeren endre
 * nettleserens sikkerhets- eller personverninnstillinger.
 */

/** Når API-klienten ikke kunne lastes i det hele tatt. */
export const PLAYER_UNAVAILABLE_MESSAGE =
  'YouTube-spilleren kunne ikke lastes. Kanskje er du uten nett, eller YouTube er blokkert her.'

export const AUTOPLAY_BLOCKED_MESSAGE =
  'Nettleseren stoppet automatisk avspilling. Trykk på avspillingsknappen i videoen.'

export const TOO_SMALL_MESSAGE = 'Videoen har ikke plass til å spilles av her.'

export function playerErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return 'YouTube godtok ikke videoreferansen.'
    case 5:
      return 'Videoen kan ikke spilles av i denne nettleseren.'
    case 100:
      return 'Videoen finnes ikke lenger, eller den er privat.'
    case 101:
    case 150:
      // YouTube gir den samme koden når eieren har slått av innebygging og når
      // YouTube selv stopper avspillingen her (f.eks. robotvern i et nettverk),
      // så meldingen skylder ikke på noen av dem.
      return 'YouTube tillater ikke at videoen spilles av her. Eieren kan ha slått av innebygging, eller YouTube kan ha stoppet avspillingen. Prøv «Åpne i YouTube».'
    case 153:
      return 'YouTube avviste avspillingen fordi den ikke fikk vite hvor videoen vises fra.'
    default:
      return 'Videoen kunne ikke spilles av.'
  }
}
