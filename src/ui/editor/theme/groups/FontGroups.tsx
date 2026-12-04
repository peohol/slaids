/**
 * Skriftfanens grupper: hvilke fonter titler og brødtekst settes i, og hvor
 * stor all tekst er.
 *
 * En font tas først i bruk når nettleseren faktisk kan tegne den: en font som
 * ikke vil laste, godtas ikke stille og tegnes med reservefonten – endringen
 * avvises og det sies høyt.
 */

import { useState } from 'react'
import { FONT_OPTIONS, findFontByStack } from '../../../../domain/fonts'
import { FONT_SCALE_PRESETS } from '../../../../domain/metrics'
import { notify } from '../../../../state/toast'
import { ensureWebFonts } from '../../../fonts'
import { ThemeGroup } from '../ThemeGroup'
import { applyThemePatch, themeGroupReset } from '../themeChange'
import { useThemeBusy } from '../themeWorkspaceContext'
import type { ThemeTabProps } from '../themeTabs'
import { PresetButtons } from './PresetButtons'

type FontField = 'heading' | 'body'

export function FontFamilyGroup({ presentation }: ThemeTabProps) {
  const theme = presentation.theme
  /** Hvilket felt som venter på at fonten skal kunne måles. */
  const [loading, setLoading] = useState<FontField | null>(null)
  useThemeBusy('font', loading !== null)

  const applyFont = async (field: FontField, stack: string): Promise<void> => {
    setLoading(field)
    try {
      const { failed } = await ensureWebFonts([stack])
      if (failed.length > 0) {
        notify.error(
          `Fonten «${failed.join('», «')}» kunne ikke lastes, så den kan ikke tas i bruk nå. Sjekk nettverket og prøv igjen.`,
        )
        return
      }
      applyThemePatch(
        `theme-${field}-font`,
        field === 'heading' ? { headingFontFamily: stack } : { bodyFontFamily: stack },
      )
    } finally {
      setLoading(null)
    }
  }

  const select = (field: FontField, label: string, value: string) => (
    <div className="field">
      <label htmlFor={`theme-${field}-font`}>{label}</label>
      <select
        id={`theme-${field}-font`}
        className="select"
        value={value}
        data-testid={`theme-${field}-font`}
        disabled={loading !== null}
        onChange={(event) => void applyFont(field, event.target.value)}
      >
        {FONT_OPTIONS.map((font) => (
          <option key={font.id} value={font.stack} style={{ fontFamily: font.stack }}>
            {font.label}
          </option>
        ))}
      </select>
    </div>
  )

  return (
    <ThemeGroup
      id="fonts"
      title="Fonter"
      {...themeGroupReset(theme, ['headingFontFamily', 'bodyFontFamily'], 'theme-fonts-reset')}
    >
      <div className="theme-fonts" data-font-loading={loading ?? 'none'}>
        {select('heading', 'Titler', theme.headingFontFamily)}
        {select('body', 'Brødtekst', theme.bodyFontFamily)}
        {loading !== null && (
          <p className="hint" data-testid="font-loading">
            Laster{' '}
            {findFontByStack(loading === 'heading' ? theme.headingFontFamily : theme.bodyFontFamily)
              ?.label ?? 'fonten'}
            … endringen tas i bruk når fonten er klar.
          </p>
        )}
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
