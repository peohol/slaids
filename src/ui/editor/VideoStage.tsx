/**
 * En videoslide på redigeringsflaten (§ 26.1, 1A.2).
 *
 * Alltid statisk: siden tegnes av `DeckPageView` uten avspillingskapabilitet,
 * slik filmstripen tegner den, så redigering aldri kontakter YouTube eller
 * Vimeo. Videoen
 * forhåndsvises i videodialogen, og spilles i presentasjonsmodus.
 */

import { authoredPage } from '../../domain/pages'
import type { VideoSlide } from '../../domain/types'
import { DeckPageView } from '../slide/DeckPageView'
import { StageSurface } from './StageSurface'
import type { StageZoom } from './stageView'

export function VideoStage({
  slide,
  zoom,
  onZoomChange,
}: {
  slide: VideoSlide
  zoom?: StageZoom
  onZoomChange?: (update: (current: StageZoom) => StageZoom) => void
}) {
  return (
    <StageSurface
      kind="video"
      zoom={zoom}
      onZoomChange={onZoomChange}
      note="Videoen spilles av i presentasjonsmodus. Lenke, tider og valg endres i panelet til høyre, der du også kan forhåndsvise den."
    >
      {() => <DeckPageView page={authoredPage(slide)} />}
    </StageSurface>
  )
}
