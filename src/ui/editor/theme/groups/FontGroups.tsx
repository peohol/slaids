/**
 * Skriftfanens grupper (§ 15.6 B): hvilke skrifter temaet bruker, et
 * eksempel på dem, og hvor stor all tekst er.
 *
 * Skriftvelgeren står rett i fanen, ikke i en popover over sliden: hvert valg
 * vises straks på gjeldende slide, og velgeren skal ikke dekke det man ser
 * etter. Knappene over velgeren sier hvilken tekst valget gjelder: den felles
 * skriften, eller titler, korttitler og brødtekst, som enten følger den felles
 * eller har sin egen (`ThemeFonts`).
 *
 * En skrift tas først i bruk når nettleseren faktisk kan tegne den
 * (`useFontCommit`): en skrift som ikke vil laste, godtas ikke stille og
 * tegnes med reservefonten – endringen avvises og det sies høyt.
 */

import { useMemo, useState } from 'react'
import {
  findFontById,
  findFontByStack,
  fontLabelFor,
  renderFontStack,
  themeFont,
  type FontOption,
  type ThemeFontRole,
  type ThemeFonts,
} from '../../../../domain/fonts'
import { FONT_SCALE_PRESETS } from '../../../../domain/metrics'
import type { PresentationTheme } from '../../../../domain/types'
import { useEditorStore } from '../../../../state/store'
import { FontPicker, categoryLabel, fontLimitations, useFontCommit } from '../../FontPicker'
import { useWebFonts } from '../../../useWebFonts'
import { ThemeGroup } from '../ThemeGroup'
import { applyThemePatch, themeGroupReset } from '../themeChange'
import { useThemeTask } from '../themeWorkspaceContext'
import type { ThemeTabProps } from '../themeTabs'
import { PresetButtons } from './PresetButtons'

/**
 * Tekstene temaet har en skrift for: den felles skriften og hver rolle som kan
 * ha sin egen (`THEME_FONT_ROLES`). En rolle uten egen skrift følger den
 * felles, også når den endres senere.
 */
type FontSlot = 'base' | ThemeFontRole

interface FontSlotView {
  slot: FontSlot
  /** Kort id til testid-er og angresteg. */
  id: string
  label: string
}

const FONT_SLOTS: readonly FontSlotView[] = [
  { slot: 'base', id: 'base', label: 'Felles' },
  { slot: 'titles', id: 'titles', label: 'Titler' },
  { slot: 'cardTitles', id: 'card-titles', label: 'Korttitler' },
  { slot: 'body', id: 'body', label: 'Brødtekst' },
]

function slotStack(theme: PresentationTheme, slot: FontSlot): string {
  return slot === 'base' ? theme.fonts.base : themeFont(theme, slot)
}

function followsBase(theme: PresentationTheme, slot: FontSlot): boolean {
  return slot !== 'base' && theme.fonts[slot] === undefined
}

/** Skriftene med én plass endret: en stabel, eller `undefined` for å følge den felles. */
function withSlot(fonts: ThemeFonts, slot: FontSlot, stack: string | undefined): ThemeFonts {
  if (slot === 'base') return { ...fonts, base: stack ?? fonts.base }
  const next: ThemeFonts = { ...fonts }
  if (stack === undefined) delete next[slot]
  else next[slot] = stack
  return next
}

/**
 * Endre én plass. Skriftene leses fra butikken i øyeblikket endringen gjøres,
 * ikke fra tegningen: en skrift kan ha brukt tid på å laste.
 */
function applySlot(view: FontSlotView, stack: string | undefined, fallback: ThemeFonts): void {
  const fonts = useEditorStore.getState().presentation?.theme.fonts ?? fallback
  applyThemePatch(`theme-${view.id}-font`, { fonts: withSlot(fonts, view.slot, stack) })
}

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
  const [slotId, setSlotId] = useState(FONT_SLOTS[0].id)
  const view = FONT_SLOTS.find((entry) => entry.id === slotId) ?? FONT_SLOTS[0]
  const value = slotStack(theme, view.slot)
  const following = followsBase(theme, view.slot)
  const { pendingId, commit } = useFontCommit()
  const track = useThemeTask()

  return (
    <ThemeGroup id="fonts" title="Skrifter" wide {...themeGroupReset(theme, ['fonts'], 'theme-fonts-reset')}>
      <div className="theme-fonts" data-font-loading={pendingId ?? 'none'}>
        <FontPicker
          value={value}
          label={`Skrift for ${view.label.toLowerCase()}`}
          pendingId={pendingId}
          header={
            <>
              <div className="theme-fonts__roles" role="group" aria-label="Skriften for">
                {FONT_SLOTS.map((entry) => {
                  const follows = followsBase(theme, entry.slot)
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      className={entry.id === view.id ? 'theme-fonts__role is-active' : 'theme-fonts__role'}
                      aria-pressed={entry.id === view.id}
                      onClick={() => setSlotId(entry.id)}
                      disabled={pendingId !== null}
                      data-testid={`theme-${entry.id}-font`}
                      data-font-id={findFontByStack(slotStack(theme, entry.slot))?.id ?? ''}
                      data-follows-base={follows}
                    >
                      <span className="theme-fonts__role-label">{entry.label}</span>
                      <span className="theme-fonts__role-font">
                        {follows ? 'Følger felles' : fontLabelFor(slotStack(theme, entry.slot))}
                      </span>
                    </button>
                  )
                })}
              </div>
              <div className="theme-fonts__facts">
                <p data-testid="theme-font-facts">
                  {view.slot === 'base'
                    ? `${fontFacts(value)}. Brukes av alt som ikke har egen skrift.`
                    : following
                      ? `Følger den felles skriften (${fontLabelFor(value)}). Velg en skrift for å gi ${view.label.toLowerCase()} sin egen.`
                      : fontFacts(value)}
                </p>
                {!following && view.slot !== 'base' && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    data-testid="theme-font-follow-base"
                    disabled={pendingId !== null}
                    onClick={() => applySlot(view, undefined, theme.fonts)}
                  >
                    Følg felles
                  </button>
                )}
              </div>
            </>
          }
          footer={
            pendingId !== null && (
              <p className="hint" data-testid="font-loading">
                Laster {findFontById(pendingId)?.label ?? 'skriften'} … endringen tas i bruk når skriften er klar.
              </p>
            )
          }
          onPick={(font) => void track(commit(font, following ? '' : value, (stack) => applySlot(view, stack, theme.fonts)))}
        />
      </div>
    </ThemeGroup>
  )
}

/**
 * Titler, korttitler og brødtekst i temaets egne skrifter, så valget kan
 * bedømmes uten å lete etter en slide som har alle (§ 15.6 B).
 */
/** Eksempelet for hver rolle, i den størrelsen og vekten rollen har på sliden. */
const FONT_SAMPLES: readonly { role: ThemeFontRole; className: string; text: string }[] = [
  { role: 'titles', className: 'theme-font-sample__title', text: 'Ærlige svar på store spørsmål' },
  { role: 'cardTitles', className: 'theme-font-sample__card-title', text: 'Tre funn fra høstens måling' },
  {
    role: 'body',
    className: 'theme-font-sample__body',
    text: 'Brødteksten bærer innholdet. Den skal være lett å lese på avstand, også med æ, ø og å – og tall som 1 234,56.',
  },
]

export function FontSampleGroup({ shown }: ThemeTabProps) {
  return (
    <ThemeGroup id="font-sample" title="Eksempel">
      <div className="theme-font-sample" data-testid="theme-font-sample">
        {FONT_SAMPLES.map(({ role, className, text }) => (
          <FontSample key={role} role={role} stack={themeFont(shown.theme, role)} className={className} text={text} />
        ))}
      </div>
    </ThemeGroup>
  )
}

/**
 * Ett eksempel, med det skriften ikke kan sagt rett under: mangler den tegn,
 * eller er den ennå ikke lastet eller kunne ikke lastes, står det der – og
 * teksten, som da er tegnet med reservefonten, vises nedtonet, så den ikke
 * kan forveksles med den valgte skriften.
 */
function FontSample({ role, stack, className, text }: { role: ThemeFontRole; stack: string; className: string; text: string }) {
  const stacks = useMemo(() => [stack], [stack])
  const { state } = useWebFonts(stacks, text)
  const font = findFontByStack(stack)
  const notes = [
    ...(font ? fontLimitations(font) : []),
    ...(state === 'pending' ? ['lastes …'] : state === 'failed' ? ['kunne ikke lastes, vises med reservefonten'] : []),
  ]
  return (
    <div className="theme-font-sample__item" data-font-state={state} data-testid={`theme-font-sample-${role}`}>
      <p className={className} style={{ fontFamily: renderFontStack(stack) }}>
        {text}
      </p>
      {notes.length > 0 && (
        <p className="theme-font-sample__note" data-testid={`theme-font-sample-${role}-note`}>
          {fontLabelFor(stack)}: {notes.join(', ')}
        </p>
      )}
    </div>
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
