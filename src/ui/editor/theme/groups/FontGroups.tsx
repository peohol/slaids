/**
 * Skriftfanens grupper: hvilke fonter titler og brødtekst settes i, og hvor
 * stor all tekst er.
 *
 * En font tas først i bruk når nettleseren faktisk kan tegne den: en font som
 * ikke vil laste, godtas ikke stille og tegnes med reservefonten – endringen
 * avvises og det sies høyt.
 */

import { useState } from 'react'
import { FONT_OPTIONS, findFontByStack, themeFont } from '../../../../domain/fonts'
import { FONT_SCALE_PRESETS } from '../../../../domain/metrics'
import { useEditorStore } from '../../../../state/store'
import { notify } from '../../../../state/toast'
import { ensureWebFonts } from '../../../fonts'
import { ThemeGroup } from '../ThemeGroup'
import { applyThemePatch, themeGroupReset } from '../themeChange'
import { useThemeBusy } from '../themeWorkspaceContext'
import type { ThemeTabProps } from '../themeTabs'
import { PresetButtons } from './PresetButtons'

type FontField = 'titles' | 'body'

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
      // Titlene er den felles skriften; brødteksten holdes fast på sin egen, så
      // et nytt valg for titlene ikke også endrer brødteksten.
      const fonts = useEditorStore.getState().presentation?.theme.fonts ?? theme.fonts
      const current = { ...theme, fonts }
      applyThemePatch(
        `theme-${field === 'titles' ? 'heading' : 'body'}-font`,
        field === 'titles'
          ? { fonts: { ...fonts, base: stack, body: themeFont(current, 'body') } }
          : { fonts: { ...fonts, body: stack } },
      )
    } finally {
      setLoading(null)
    }
  }

  const select = (field: FontField, label: string) => {
    const id = `theme-${field === 'titles' ? 'heading' : 'body'}-font`
    return (
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <select
          id={id}
          className="select"
          value={themeFont(theme, field)}
          data-testid={id}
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
  }

  return (
    <ThemeGroup
      id="fonts"
      title="Fonter"
      {...themeGroupReset(theme, ['fonts'], 'theme-fonts-reset')}
    >
      <div className="theme-fonts" data-font-loading={loading ?? 'none'}>
        {select('titles', 'Titler')}
        {select('body', 'Brødtekst')}
        {loading !== null && (
          <p className="hint" data-testid="font-loading">
            Laster{' '}
            {findFontByStack(themeFont(theme, loading))?.label ?? 'fonten'}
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
