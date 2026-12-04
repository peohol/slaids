/**
 * Fargefanens farger: forsidens bakgrunn og aksent (§ 8.5).
 *
 * Fargene er forsidens, ikke globale. De gjelder forsiden og slidene fram til
 * neste inndeling; senere inndelinger beholder sine egne. Gruppen sier derfor
 * hvilken del av dekket den gjelder, og sier fra når sliden personen ser på,
 * hører til en annen inndeling – ellers ville en endring her se ut til å ikke
 * virke.
 *
 * Lesbarheten sjekkes med den samme beregningen som kontrastmerket på scenen
 * (`fillWarnings`), så en gradient eller gjennomsiktig pille ingen tekstfarge
 * kan leses godt på, nevnes diskret også her.
 */

import { setSectionAccentColor, setSectionBackgroundColor } from '../../../../domain/commands'
import { fillWarningExplanations, fillWarnings } from '../../../../domain/fillWarnings'
import { sectionGoverning } from '../../../../domain/presentation'
import { docToPlainText } from '../../../../domain/richdoc'
import { useEditorStore } from '../../../../state/store'
import { FillPickerButton } from '../../../components/fill/FillPickerButton'
import { measuredAspect, PILL_ASPECT, sectionPillInStrip } from '../../../components/fill/FillPicker'
import { presentationFill } from '../../../components/fill/presentationFill'
import { Icon } from '../../../components/Icon'
import { ThemeGroup } from '../ThemeGroup'
import type { ThemeTabProps } from '../themeTabs'

export function FrontColorsGroup({ presentation, shown }: ThemeTabProps) {
  const front = presentation.slides[0]
  const currentSlideId = useEditorStore((state) => state.currentSlideId)
  const governing = currentSlideId ? sectionGoverning(presentation, currentSlideId) : front
  const elsewhere = governing.id !== front.id
  const warnings = fillWarningExplanations(fillWarnings(shown, front.id))

  return (
    <ThemeGroup
      id="front-colors"
      title="Forsidens farger"
      hint="Gjelder forsiden og slidene fram til første inndeling. Senere inndelinger beholder sine egne farger."
    >
      <div className="theme-colors">
        <FillPickerButton
          target={`background:${front.id}`}
          value={front.backgroundColor}
          label="Bakgrunnsfarge"
          testId="theme-front-background"
          {...presentationFill('section-background', (current, color) =>
            setSectionBackgroundColor(current, current.slides[0].id, color),
          )}
        />
        <FillPickerButton
          target={`accent:${front.id}`}
          value={front.accentColor}
          label="Aksentfarge"
          testId="theme-front-accent"
          // Forsidens tittelpille i filmstripen: scenen kan vise en annen side.
          objectAspect={measuredAspect(sectionPillInStrip(front.id), PILL_ASPECT)}
          {...presentationFill('section-accent', (current, color) =>
            setSectionAccentColor(current, current.slides[0].id, color),
          )}
        />
      </div>
      {warnings.length > 0 && (
        <p className="theme-note theme-note--warn" data-testid="theme-front-contrast">
          <Icon name="info" size={14} />
          <span>{warnings.join(' ')}</span>
        </p>
      )}
      {elsewhere && (
        <p className="theme-note" data-testid="theme-colors-other-section">
          <Icon name="info" size={14} />
          <span>
            Sliden du ser på hører til inndelingen «{docToPlainText(governing.title) || 'Uten tittel'}», som har
            egne farger. Dem endrer du i inndelingens egenskaper.
          </span>
        </p>
      )}
    </ThemeGroup>
  )
}
