/**
 * En videoslide (§ 26.1, 1A.2).
 *
 * Én video over hele den logiske 1600 × 900-flaten, kant til kant på svart:
 * ingen sonetre, tittel, marger, logo eller tegnet fremdriftslinje. Sliden
 * teller likevel med i dekkets fremdrift. Leverandørens spiller letterboxer selv filmen
 * innenfor flaten, så verken 16:9 eller stående video blir forvrengt eller
 * beskåret.
 *
 * Om videoen kan spilles, avgjøres av flaten rundt (`VideoPlayback.tsx`);
 * overalt ellers – filmstrip, redigeringsflate, forhåndsvisning, PDF – er den
 * bare plassholderen.
 */

import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../domain/constants'
import type { VideoSlide } from '../../domain/types'
import { VideoSurface } from '../video/VideoSurface'

export function VideoPageView({ slide }: { slide: VideoSlide }) {
  return (
    <div
      className="slide video-page"
      data-testid="video-page"
      data-slide-id={slide.id}
      style={{ width: SLIDE_WIDTH, height: SLIDE_HEIGHT, background: '#000' }}
    >
      {/* Nøklet på sliden: et sidebytte til en annen videoslide gir en ny
          flate, så ingen spiller eller valg følger med. */}
      <VideoSurface key={slide.id} video={slide.video} variant="slide" playKey={slide.id} />
    </div>
  )
}
