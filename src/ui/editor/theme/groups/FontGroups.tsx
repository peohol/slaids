/**
 * Skriftfanens grupper (§ 15.6 B): hvilke skrifter temaet bruker, et
 * eksempel på dem, og hvor stor all tekst er.
 *
 * Skriftvelgeren står rett i fanen, ikke i en popover over sliden: hvert valg
 * vises straks på gjeldende slide, og velgeren skal ikke dekke det man ser
 * etter. En rolleknapp over velgeren sier hvilken tekst valget gjelder.
 *
 * En skrift tas først i bruk når nettleseren faktisk kan tegne den
 * (`useFontCommit`): en skrift som ikke vil laste, godtas ikke stille og
 * tegnes med reservefonten – endringen avvises og det sies høyt.
 */

import { useState } from 'react'
import { findFontById, findFontByStack, fontLabelFor, renderFontStack, type FontOption } from '../../../../domain/fonts'
import { FONT_SCALE_PRESETS } from '../../../../domain/metrics'
import type { PresentationTheme } from '../../../../domain/types'
import { FontPicker, categoryLabel, useFontCommit } from '../../FontPicker'
import { ThemeGroup } from '../ThemeGroup'
import { applyThemePatch, themeGroupReset, type ResettableThemeKey } from '../themeChange'
import { useThemeBusy } from '../themeWorkspaceContext'
import type { ThemeTabProps } from '../themeTabs'
import { PresetButtons } from './PresetButtons'

/**
 * Tekstene temaet har en skrift for. Hver rolle vet hvor dens stabel står og
 * hvordan den endres; velgeren og eksempelet under bruker bare denne listen.
 */
interface FontRole {
  id: string
  label: string
  key: ResettableThemeKey
  stack: (theme: PresentationTheme) => string
  patch: (stack: string) => Partial<PresentationTheme>
}

const FONT_ROLES: readonly FontRole[] = [
  {
    id: 'heading',
    label: 'Titler',
    key: 'headingFontFamily',
    stack: (theme) => theme.headingFontFamily,
    patch: (stack) => ({ headingFontFamily: stack }),
  },
  {
    id: 'body',
    label: 'Brødtekst',
    key: 'bodyFontFamily',
    stack: (theme) => theme.bodyFontFamily,
    patch: (stack) => ({ bodyFontFamily: stack }),
  },
]

/** «400–700» eller «400»: vektene familien faktisk har. */
function weightRange(font: FontOption): string {
  const first = font.weights[0]
  const last = font.weights.at(-1)
  return first === last ? String(first) : `${first}–${last}`
}

/** En linje om den valgte skriften: kategori, vekter, og om fet må etterlignes. */
function fontFacts(stack: string): string {
  const font = findFontByStack(stack)
  if (!font) return 'Ukjent skrift, tegnes som den er lagret.'
  const facts = [categoryLabel(font.category), `vekter ${weightRange(font)}`]
  if (!font.webFont) facts.push('lokal, avhenger av maskinen')
  else if (!font.weights.some((weight) => weight >= 600)) facts.push('ingen fet: nettleseren lager den')
  return facts.join(' · ')
}

export function FontFamilyGroup({ presentation }: ThemeTabProps) {
  const theme = presentation.theme
  const [roleId, setRoleId] = useState(FONT_ROLES[0].id)
  const role = FONT_ROLES.find((entry) => entry.id === roleId) ?? FONT_ROLES[0]
  const value = role.stack(theme)
  const { pendingId, commit } = useFontCommit()
  useThemeBusy('font', pendingId !== null)

  return (
    <ThemeGroup
      id="fonts"
      title="Skrifter"
      wide
      {...themeGroupReset(
        theme,
        FONT_ROLES.map((entry) => entry.key),
        'theme-fonts-reset',
      )}
    >
      <div className="theme-fonts" data-font-loading={pendingId ?? 'none'}>
        <FontPicker
          value={value}
          label={`Skrift for ${role.label.toLowerCase()}`}
          pendingId={pendingId}
          header={
            <>
              <div className="theme-fonts__roles" role="group" aria-label="Skriften for">
                {FONT_ROLES.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={entry.id === role.id ? 'theme-fonts__role is-active' : 'theme-fonts__role'}
                    aria-pressed={entry.id === role.id}
                    onClick={() => setRoleId(entry.id)}
                    data-testid={`theme-${entry.id}-font`}
                    data-font-id={findFontByStack(entry.stack(theme))?.id ?? ''}
                  >
                    <span className="theme-fonts__role-label">{entry.label}</span>
                    <span className="theme-fonts__role-font">{fontLabelFor(entry.stack(theme))}</span>
                  </button>
                ))}
              </div>
              <p className="theme-fonts__facts" data-testid="theme-font-facts">
                {fontFacts(value)}
              </p>
            </>
          }
          footer={
            pendingId !== null && (
              <p className="hint" data-testid="font-loading">
                Laster {findFontById(pendingId)?.label ?? 'skriften'} … endringen tas i bruk når skriften er klar.
              </p>
            )
          }
          onPick={(font) =>
            void commit(font, value, (stack) =>
              applyThemePatch(`theme-${role.id}-font`, role.patch(stack)),
            )
          }
        />
      </div>
    </ThemeGroup>
  )
}

/**
 * Tittel og brødtekst i temaets egne skrifter, så valget kan bedømmes uten å
 * lete etter en slide som har begge (§ 15.6 B).
 */
export function FontSampleGroup({ shown }: ThemeTabProps) {
  const theme = shown.theme
  return (
    <ThemeGroup id="font-sample" title="Eksempel">
      <div className="theme-font-sample" data-testid="theme-font-sample">
        <p className="theme-font-sample__title" style={{ fontFamily: renderFontStack(theme.headingFontFamily) }}>
          Ærlige svar på store spørsmål
        </p>
        <p className="theme-font-sample__body" style={{ fontFamily: renderFontStack(theme.bodyFontFamily) }}>
          Brødteksten bærer innholdet. Den skal være lett å lese på avstand, også med æ, ø og å – og tall som
          1 234,56.
        </p>
      </div>
    </ThemeGroup>
  )
}

export function FontScaleGroup({ presentation }: ThemeTabProps) {
  const theme = presentation.theme
  return (
    <ThemeGroup
      id="font-scale"
      title="Skriftstørrelse"
      hint="Skalerer all tekst på slidene, også titler og korttitler."
      {...themeGroupReset(theme, ['fontScale'], 'theme-font-scale-reset')}
    >
      <PresetButtons
        presets={FONT_SCALE_PRESETS}
        current={theme.fontScale}
        testId="theme-font-scale"
        label="Skriftstørrelse"
        onChoose={(value) => applyThemePatch('theme-font-scale', { fontScale: value })}
      />
    </ThemeGroup>
  )
}
