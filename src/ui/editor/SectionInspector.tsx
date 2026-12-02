/**
 * A section's properties panel.
 *
 * Two colours, and they are the two things a section decides for the part of
 * the deck it opens. The accent paints its pills, and with them every heading,
 * card header and caption from here to the next section that nobody picked a
 * colour for; the background is the page colour those slides are drawn on.
 * Neither is stored on the slides that follow — they read the section — which
 * is why changing one here restyles a whole part of the deck without a single
 * stored document changing, and why a heading that *was* given a colour keeps
 * the one it was given.
 *
 * The background used to be one setting in the theme for the entire deck. It
 * is here now for the same reason the accent is: a deck reads as a run of
 * parts, and a part is what an author recolours.
 */

import { setSectionAccentColor, setSectionBackgroundColor } from '../../domain/commands'
import { useEditorStore } from '../../state/store'
import type { SectionSlide } from '../../domain/types'
import { FillPicker, measuredAspect, PILL_ASPECT, SECTION_PILL_ON_STAGE, sectionPillInStrip } from '../components/fill/FillPicker'
import { presentationFill } from '../components/fill/presentationFill'
import { InspectorHeader, InspectorPanel } from './InspectorParts'

export function SectionInspector({ section }: { section: SectionSlide }) {
  const isFront = useEditorStore((state) => state.presentation?.slides[0]?.id === section.id)

  return (
    <InspectorPanel>
      <InspectorHeader
        icon="section"
        title={isFront ? 'Forside' : 'Inndeling'}
        detail={
          isFront
            ? 'Presentasjonens første side. Den har ingen soner: bare en overskrift og en valgfri underoverskrift, begge midtstilt.'
            : 'Begynner en ny del av presentasjonen. Den har ingen soner: bare en overskrift og en valgfri underoverskrift, begge midtstilt.'
        }
      />

      <section className="inspector__section">
        <h2 className="inspector__heading">Aksentfarge</h2>
        <FillPicker
          target={`accent:${section.id}`}
          objectLabel="Aksenten"
          // Aksenten er mest av alt inndelingens tittelpille: på scenen, der
          // inndelingen vises nå, ellers i filmstripen.
          objectAspect={measuredAspect([SECTION_PILL_ON_STAGE, sectionPillInStrip(section.id)], PILL_ASPECT)}
          value={section.accentColor}
          {...presentationFill('section-accent', (current, color) => setSectionAccentColor(current, section.id, color))}
        />
        <p className="hint">
          Fargen på pillene her, og standardfargen for overskrifter, kortheadere og
          bildetekster på slidene fram til neste inndeling. De du har gitt en egen farge,
          beholder den.
        </p>
      </section>

      <section className="inspector__section">
        <h2 className="inspector__heading">Bakgrunnsfarge</h2>
        <FillPicker
          target={`background:${section.id}`}
          objectLabel="Bakgrunnen"
          value={section.backgroundColor}
          {...presentationFill('section-background', (current, color) =>
            setSectionBackgroundColor(current, section.id, color),
          )}
        />
        <p className="hint">
          Bakgrunnen på denne siden og på slidene fram til neste inndeling.
        </p>
      </section>
    </InspectorPanel>
  )
}
