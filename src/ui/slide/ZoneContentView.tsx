/** Static (non-editable) rendering of zone content. */

import { ZoneContentFrame } from './ZoneContentFrame'
import { ImagePanelView } from './ImagePanelView'
import { RichDocView } from './RichDocView'
import { VideoSurface } from '../video/VideoSurface'
import { REFERENCE_SLIDE_ID_PREFIX } from '../../domain/references'
import { captionElementId, cardTitleTextElementId } from '../../domain/keyframes/elementIds'
import type { ZoneContent } from '../../domain/types'

export function ZoneContentView({ content }: { content: ZoneContent }) {
  return (
    <ZoneContentFrame
      content={content}
      renderTitle={(card) => <RichDocView doc={card.title} className="rich-doc--title" field="title" elementId={cardTitleTextElementId(card.id)} />}
      renderField={(field) => (
        <RichDocView
          doc={field.doc}
          className={field.id.includes(REFERENCE_SLIDE_ID_PREFIX) ? 'rich-doc--reference' : undefined}
        />
      )}
      renderImage={(panel, variant) => <ImagePanelView panel={panel} variant={variant} captionId={captionElementId(content.id)} />}
      // Nøklet på innholdet: en annen video på neste side er en ny flate.
      renderVideo={(video) => <VideoSurface key={video.id} video={video.video} variant="zone" playKey={video.id} />}
    />
  )
}
