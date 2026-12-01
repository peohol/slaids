/**
 * Inngangen til `video-player.html` (§ 26.1, 1A.0): starter avspillingsverten
 * i dette vinduet. All logikk er i `host.ts`, så den kan prøves uten en ramme.
 */

import { installPlayerHost } from './host'

const mount = document.getElementById('player')
if (mount) installPlayerHost({ window, document, mount })
