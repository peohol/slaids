/**
 * Koblingsknappen ved en verdi som kan følge en felles verdi (§ 15.6 D): en
 * hel lenke når verdien er koblet og følger, en brutt lenke når den er
 * frikoblet og står fast. Et trykk bytter.
 *
 * Tilstanden står i teksten skjermlesere hører og i verktøytipset, ikke bare i
 * ikonet, og knappen er en vanlig trykknapp (`aria-pressed`) som virker med
 * tastatur og berøring. Hva et trykk gjør med verdien – frikobling starter på
 * gjeldende verdi, gjenkobling tar over den felles – er kommandoens sak.
 */

import { Icon } from '../Icon'

export interface LinkToggleProps {
  linked: boolean
  onToggle: () => void
  /** Hva verdien følger når den er koblet, som «fellesverdien». */
  source: string
  /** Hva verdien gjelder, som «Opasitet for kortbakgrunn», så knappen kan skilles fra de andre. */
  subject: string
  disabled?: boolean
  testId?: string
}

export function LinkToggle({ linked, onToggle, source, subject, disabled = false, testId }: LinkToggleProps) {
  const label = linked ? `${subject}: følger ${source}. Trykk for å frikoble.` : `${subject}: frikoblet. Trykk for å følge ${source}.`
  return (
    <button
      type="button"
      className={linked ? 'btn btn--icon btn--sm link-toggle link-toggle--linked' : 'btn btn--icon btn--sm link-toggle'}
      aria-pressed={linked}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onToggle}
      data-testid={testId}
    >
      <Icon name={linked ? 'link' : 'unlink'} size={16} />
    </button>
  )
}
