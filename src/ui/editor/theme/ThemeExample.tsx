/**
 * Eksempelskjermen: en skjerm som stikker opp til høyre over temaarbeidsflaten,
 * på samme side som Eksempel-knappen som viser den (§ 15.6 A). På stor skjerm
 * står knappen nederst i fanerekken, og valgene ligger mellom den og eksemplet.
 *
 * Den viser en standardisert slide som aldri lagres – slidetittel, begge
 * korttyper, aksent, brødtekst, en inndelingspille og logoen – tegnet av den
 * ekte rendreren (`ThemePreview`, § 15.1). Gjeldende slide viser hva temaet
 * gjør med det personen faktisk lager; eksemplet viser det som kanskje ikke står
 * på den sliden akkurat nå. Den er skjult når en presentasjon åpnes, og stor
 * nok til å se detaljene når den vises.
 */

import { deckLogoLayout } from '../../../domain/logo'
import type { Presentation } from '../../../domain/types'
import { Icon } from '../../components/Icon'
import { ThemePreview } from '../ThemePreview'

export function ThemeExample({ shown, onHide }: { shown: Presentation; onHide: () => void }) {
  const front = shown.slides[0]

  return (
    <div className="theme-example" data-testid="theme-example">
      <div className="theme-example__head">
        <span className="theme-example__label">Eksempel</span>
        <button
          type="button"
          className="btn btn--ghost btn--icon btn--sm theme-example__hide"
          onClick={onHide}
          aria-label="Skjul eksemplet"
          title="Skjul eksemplet"
          data-testid="theme-example-hide"
        >
          <Icon name="close" size={12} />
        </button>
      </div>
      <ThemePreview
        theme={shown.theme}
        background={front.backgroundColor}
        accent={front.accentColor}
        logo={deckLogoLayout(shown)}
      />
    </div>
  )
}
