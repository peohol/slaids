/**
 * Eksempelskjermen: en liten skjerm som stikker opp til venstre over
 * temaarbeidsflaten (§ 15.6 A).
 *
 * Den viser en standardisert slide som aldri lagres – slidetittel, begge
 * korttyper, aksent, brødtekst, en inndelingspille og logoen – tegnet av den
 * ekte rendreren (`ThemePreview`, § 15.1). Gjeldende slide viser hva temaet
 * gjør med det personen faktisk lager; eksemplet viser det som kanskje ikke står
 * på den sliden akkurat nå.
 *
 * Den står over nederste del av filmstripen, ikke over gjeldende slide, og kan
 * skjules uavhengig av flaten. Høyden den tar publiseres som
 * `--theme-example-height` på editoren, så filmstripen kan gi plass under seg
 * og «Ny slide» aldri blir liggende bak den.
 */

import { useLayoutEffect, useRef } from 'react'
import { deckLogoLayout } from '../../../domain/logo'
import type { Presentation } from '../../../domain/types'
import { Icon } from '../../components/Icon'
import { ThemePreview } from '../ThemePreview'

export function ThemeExample({ shown, onHide }: { shown: Presentation; onHide: () => void }) {
  const frame = useRef<HTMLDivElement>(null)
  const front = shown.slides[0]

  useLayoutEffect(() => {
    const element = frame.current
    const editor = element?.closest<HTMLElement>('.editor')
    if (!element || !editor) return
    const publish = (): void => {
      editor.style.setProperty('--theme-example-height', `${Math.ceil(element.offsetHeight)}px`)
    }
    publish()
    const observer = new ResizeObserver(publish)
    observer.observe(element)
    return () => {
      observer.disconnect()
      editor.style.removeProperty('--theme-example-height')
    }
  }, [])

  return (
    <div className="theme-example" ref={frame} data-testid="theme-example">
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
