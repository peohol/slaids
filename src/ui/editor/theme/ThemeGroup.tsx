/**
 * Én gruppe i temaarbeidsflaten: et avgrenset felt med navn, kontrollene sine
 * og – der det gir mening – en knapp som setter gruppen tilbake til standard.
 *
 * Alle faner bygges av slike grupper, så flaten ser lik ut uansett hvilken
 * arbeidspakke som har laget innholdet: samme ramme, samme overskrift, samme
 * tilbakestilling. På stor skjerm står gruppene side om side; på en kompakt
 * flate står de under hverandre og kan legges sammen, så en lang fane kan
 * skummes. Hvilke grupper som er lagt sammen, huskes i arbeidsflatens tilstand,
 * ikke her, så det overlever at flaten tegnes på nytt i det andre skallet.
 *
 * Et vanlig `fieldset` med `legend`: en skjermleser hører gruppens navn før
 * hver kontroll i den, uten at noen trenger å huske `aria-labelledby`.
 */

import { useId, type ReactNode } from 'react'
import { Icon } from '../../components/Icon'
import { useThemeWorkspace } from './themeWorkspaceStore'
import { useThemeShell } from './themeWorkspaceContext'

export interface ThemeGroupProps {
  /** Varig id, brukt til å huske om gruppen er lagt sammen og i testene (`theme-group-<id>`). */
  id: string
  title: string
  /**
   * Sett gruppen tilbake til standard, som ett angrebart steg. Uten den har
   * gruppen ingen tilbakestillingsknapp.
   */
  onReset?: () => void
  /** Gruppen står allerede på standard: knappen vises, men kan ikke trykkes. */
  resetDisabled?: boolean
  /** Hva knappen setter tilbake, for skjermlesere: «Tilbakestill <title>» om ikke annet er sagt. */
  resetLabel?: string
  /** Flere knapper i gruppens overskrift, foran tilbakestillingen (f.eks. «Lagre som mal …»). */
  actions?: ReactNode
  /** Bred gruppe: får plass til flere kontroller side om side på stor skjerm. */
  wide?: boolean
  /** En kort forklaring under kontrollene. */
  hint?: ReactNode
  children: ReactNode
}

export function ThemeGroup({
  id,
  title,
  onReset,
  resetDisabled = false,
  resetLabel,
  actions,
  wide = false,
  hint,
  children,
}: ThemeGroupProps) {
  const shell = useThemeShell()
  const closed = useThemeWorkspace((state) => shell === 'compact' && state.closedGroups.has(id))
  const toggleGroup = useThemeWorkspace((state) => state.toggleGroup)
  const bodyId = useId()

  return (
    <fieldset
      className="theme-group"
      data-testid={`theme-group-${id}`}
      data-wide={wide ? '' : undefined}
      data-closed={closed ? '' : undefined}
    >
      <legend className="theme-group__legend">
        {shell === 'compact' ? (
          <button
            type="button"
            className="theme-group__toggle"
            aria-expanded={!closed}
            aria-controls={bodyId}
            onClick={() => toggleGroup(id)}
          >
            <Icon name={closed ? 'chevron-right' : 'chevron-down'} size={14} />
            {title}
          </button>
        ) : (
          <span className="theme-group__title">{title}</span>
        )}
        {actions && <span className="theme-group__actions">{actions}</span>}
        {onReset && (
          <button
            type="button"
            className="btn btn--ghost btn--icon btn--sm theme-group__reset"
            onClick={onReset}
            disabled={resetDisabled}
            aria-label={resetLabel ?? `Tilbakestill ${title.toLowerCase()}`}
            title={resetDisabled ? 'Står allerede på standard' : (resetLabel ?? 'Tilbakestill til standard')}
            data-testid={`theme-group-${id}-reset`}
          >
            <Icon name="reset" size={14} />
          </button>
        )}
      </legend>
      <div className="theme-group__body" id={bodyId} hidden={closed}>
        {children}
        {hint && <p className="hint theme-group__hint">{hint}</p>}
      </div>
    </fieldset>
  )
}
