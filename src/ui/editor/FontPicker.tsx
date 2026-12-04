/**
 * Skriftvelgeren (§ 15.6 B): hele Google Fonts-katalogen og de lokale
 * fontene, med søk, kategori, skriftsystem, sortering, favoritter og nylig
 * brukte – og hver familie vist i seg selv.
 *
 * Velgeren vet ingenting om temaet. Den får en lagret fontstabel og svarer med
 * fonten som ble valgt; `useFontCommit` under er det som laster fonten før
 * valget tas i bruk og husker det som nylig brukt.
 *
 * Rader tegnes i porsjoner etter hvert som listen rulles, og bare synlige rader
 * henter eksempelet sitt (`ui/fontSamples.ts`). Mens et eksempel lastes, vises
 * ikke teksten i en reservefont som om den var familien: raden sier at den
 * lastes.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  CURATED_FONT_OPTIONS,
  findFontById,
  findFontByStack,
  isWebFont,
  type FontOption,
} from '../../domain/fonts'
import {
  DEFAULT_FONT_SUBSET,
  FONT_CATEGORIES,
  FONT_SUBSETS,
  searchFonts,
  type FontSort,
} from '../../domain/fontSearch'
import { toggledFavoriteFont, withRecentFont } from '../../domain/userSettings'
import { repository } from '../../persistence/activeRepository'
import { notify } from '../../state/toast'
import { updateUserSettings, useUserSettings } from '../../state/userSettings'
import { Icon } from '../components/Icon'
import { ensureWebFonts, webFontsReady } from '../fonts'
import { deckCharacters, deckPages } from '../../domain/pages'
import { useEditorStore } from '../../state/store'
import { beginFontChoice } from './fontChoice'
import {
  fontSampleFamily,
  fontHasLatin,
  fontSampleText,
  fontSampleState,
  retryFontSample,
  subscribeFontSample,
  wantFontSample,
} from '../fontSamples'

/* ------------------------------------------------------------------ *
 * Navn
 * ------------------------------------------------------------------ */

const CATEGORY_LABELS: Readonly<Record<string, string>> = {
  'sans-serif': 'Sans-serif',
  serif: 'Serif',
  display: 'Display',
  handwriting: 'Håndskrift',
  monospace: 'Monospace',
}

const SUBSET_LABELS: Readonly<Record<string, string>> = {
  latin: 'Latin (norsk)',
  'latin-ext': 'Utvidet latin',
  cyrillic: 'Kyrillisk',
  'cyrillic-ext': 'Utvidet kyrillisk',
  greek: 'Gresk',
  'greek-ext': 'Utvidet gresk',
  vietnamese: 'Vietnamesisk',
  arabic: 'Arabisk',
  hebrew: 'Hebraisk',
  japanese: 'Japansk',
  korean: 'Koreansk',
  'chinese-simplified': 'Kinesisk (forenklet)',
  'chinese-traditional': 'Kinesisk (tradisjonell)',
  'chinese-hongkong': 'Kinesisk (Hongkong)',
  thai: 'Thai',
  math: 'Matematiske tegn',
  symbols: 'Symboler',
  emoji: 'Emoji',
  music: 'Noter',
}

/** «old-italic» → «Old italic»: Googles eget navn når vi ikke har et norsk. */
function readable(slug: string): string {
  const words = slug.replace(/-/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export const categoryLabel = (category: string): string => CATEGORY_LABELS[category] ?? readable(category)
export const subsetLabel = (subset: string): string => SUBSET_LABELS[subset] ?? readable(subset)

/* ------------------------------------------------------------------ *
 * Én rad
 * ------------------------------------------------------------------ */

/** Eksempelets tilstand; `null` for en font uten prøvetekst, der ingenting lastes. */
function useFontSample(
  font: FontOption,
  text: string | null,
  element: HTMLElement | null,
  root: HTMLElement | null,
) {
  const state = useSyncExternalStore(
    (listener) => (text === null ? () => {} : subscribeFontSample(font, text, listener)),
    () => (text === null ? null : fontSampleState(font, text)),
  )
  useEffect(() => {
    if (!element || text === null) return
    if (typeof IntersectionObserver === 'undefined') return wantFontSample(font, text)
    let release: (() => void) | null = null
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && !release) release = wantFontSample(font, text)
        else if (!entry?.isIntersecting && release) {
          release()
          release = null
        }
      },
      { root, rootMargin: '160px 0px' },
    )
    observer.observe(element)
    return () => {
      observer.disconnect()
      release?.()
    }
  }, [font, text, element, root])
  return state
}

interface RowProps {
  font: FontOption
  /** Skriftsystemet det filtreres på, så eksempelet vises i det. */
  subset: string
  selected: boolean
  favorite: boolean
  pending: boolean
  /** Et annet valg lastes: ingen ny skrift kan velges før det er avgjort. */
  busy: boolean
  root: HTMLElement | null
  onPick: (font: FontOption) => void
  onToggleFavorite: (font: FontOption) => void
}

/**
 * Det en skrift ikke kan, kort sagt: en lokal skrift avhenger av maskinen, en
 * skrift uten latinske bokstaver har bare sine egne skriftsystemer, og en
 * latinsk webfont uten målt bredde mangler æ, ø eller å. Vises både i
 * velgeren og under temaets eksempel.
 */
export function fontLimitations(font: FontOption): string[] {
  return [
    ...(isWebFont(font) ? [] : ['lokal, avhenger av maskinen']),
    ...(!fontHasLatin(font)
      ? [`bare ${font.subsets.map(subsetLabel).join(', ')}`]
      : isWebFont(font) && font.advance === undefined
        ? ['mangler æ, ø eller å']
        : []),
  ]
}

function FontRow({ font, subset, selected, favorite, pending, busy, root, onPick, onToggleFavorite }: RowProps) {
  const [element, setElement] = useState<HTMLLIElement | null>(null)
  const text = fontSampleText(font, subset)
  const state = useFontSample(font, text, element, root)
  const ready = state === 'ready'
  const family = text === null ? undefined : fontSampleFamily(font, text)
  const latin = fontHasLatin(font)
  const notes = [categoryLabel(font.category), ...fontLimitations(font)]
  return (
    <li ref={setElement} className="font-row" data-selected={selected || undefined}>
      <button
        type="button"
        className="font-row__star"
        aria-pressed={favorite}
        aria-label={favorite ? `Fjern ${font.label} fra favoritter` : `Legg ${font.label} til i favoritter`}
        title={favorite ? 'Fjern fra favoritter' : 'Legg til i favoritter'}
        onClick={() => onToggleFavorite(font)}
        data-testid={`font-favorite-${font.id}`}
      >
        <Icon name="star" />
      </button>
      <button
        type="button"
        className="font-row__main"
        aria-pressed={selected}
        onClick={() => onPick(font)}
        disabled={busy}
        data-font-id={font.id}
        data-sample={state ?? 'none'}
        data-testid={`font-option-${font.id}`}
      >
        <span className="font-row__name" style={ready && latin ? { fontFamily: family } : undefined}>
          {font.label}
        </span>
        <span className="font-row__notes">{notes.join(' · ')}</span>
        {text === null ? (
          <span className="font-row__sample font-row__sample--missing">
            Ingen prøvetekst for dette skriftsystemet.
          </span>
        ) : state === 'failed' ? (
          <span className="font-row__sample font-row__sample--failed">Eksempelet kunne ikke lastes.</span>
        ) : ready ? (
          <span className="font-row__sample" style={{ fontFamily: family }}>
            {text}
          </span>
        ) : (
          <span className="font-row__sample font-row__sample--loading" aria-hidden>
            <span className="font-row__skeleton" />
          </span>
        )}
        {pending ? (
          <span className="font-row__status">Laster …</span>
        ) : selected ? (
          <Icon name="check" className="font-row__check" />
        ) : null}
      </button>
      {state === 'failed' && text !== null && (
        <button
          type="button"
          className="btn btn--sm font-row__retry"
          onClick={() => retryFontSample(font, text)}
          aria-label={`Prøv å laste eksempelet for ${font.label} igjen`}
        >
          Prøv igjen
        </button>
      )}
    </li>
  )
}

/* ------------------------------------------------------------------ *
 * Velgeren
 * ------------------------------------------------------------------ */

const VIEWS = [
  { id: 'all', label: 'Alle' },
  { id: 'favorites', label: 'Favoritter' },
  { id: 'recent', label: 'Nylig' },
  { id: 'curated', label: 'Utvalgte' },
] as const
type View = (typeof VIEWS)[number]['id']

/** Rader som tegnes om gangen; flere kommer når listen rulles til bunnen. */
const PAGE = 40

export interface FontPickerProps {
  /** Den lagrede fontstabelen som er valgt nå. */
  value: string
  onPick: (font: FontOption) => void
  /** Fonten som lastes før den tas i bruk, om noen. */
  pendingId?: string | null
  /** Hva velgeren velger for, til skjermlesere: «Skrift for titler». */
  label: string
  /** Søkefeltet får fokus når velgeren vises. */
  autoFocus?: boolean
  /** Står over søkefeltet, i samme spalte som filtrene. */
  header?: ReactNode
  /** Står under filtrene, i samme spalte. */
  footer?: ReactNode
}

function byIds(ids: readonly string[]): FontOption[] {
  return ids.flatMap((id) => findFontById(id) ?? [])
}

export function FontPicker({
  value,
  onPick,
  pendingId = null,
  label,
  autoFocus,
  header,
  footer,
}: FontPickerProps) {
  const favorites = useUserSettings((state) => state.favoriteFonts)
  const recent = useUserSettings((state) => state.recentFonts)
  const [view, setView] = useState<View>('all')
  const [text, setText] = useState('')
  const [category, setCategory] = useState('')
  const [subset, setSubset] = useState(DEFAULT_FONT_SUBSET)
  const [sort, setSort] = useState<FontSort>('popularity')
  const [list, setList] = useState<HTMLUListElement | null>(null)
  const sentinel = useRef<HTMLLIElement | null>(null)
  const selectedId = findFontByStack(value)?.id ?? null

  const fonts = useMemo(() => {
    if (view === 'all') return searchFonts({ text, category, subset, sort })
    const source =
      view === 'favorites' ? byIds(favorites) : view === 'recent' ? byIds(recent) : CURATED_FONT_OPTIONS
    // Favorittene og de nylig brukte står i sin egen rekkefølge; søket snevrer inn.
    return text ? searchFonts({ text, sort }, source) : [...source]
  }, [view, text, category, subset, sort, favorites, recent])

  // Et nytt utvalg begynner øverst, med første porsjon.
  const [page, setPage] = useState({ fonts, count: PAGE })
  const shown = page.fonts === fonts ? page.count : PAGE
  useEffect(() => {
    list?.scrollTo?.({ top: 0 })
  }, [fonts, list])

  useEffect(() => {
    const end = sentinel.current
    if (!end || !list || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setPage((current) => ({ fonts, count: (current.fonts === fonts ? current.count : PAGE) + PAGE }))
        }
      },
      { root: list, rootMargin: '240px 0px' },
    )
    observer.observe(end)
    return () => observer.disconnect()
  }, [list, shown, fonts])

  const toggleFavorite = useCallback((font: FontOption) => {
    updateUserSettings(repository, (current) => ({
      favoriteFonts: toggledFavoriteFont(current.favoriteFonts, font.id),
    })).catch(() => notify.error('Favorittene kunne ikke lagres. Prøv igjen.'))
  }, [])

  /** Pil opp og ned flytter mellom radene, Home og End til første og siste. */
  const moveFocus = (event: KeyboardEvent<HTMLUListElement>): void => {
    const rows = [...(list?.querySelectorAll<HTMLButtonElement>('.font-row__main') ?? [])]
    const index = rows.indexOf(document.activeElement as HTMLButtonElement)
    const target =
      event.key === 'ArrowDown'
        ? rows[Math.min(rows.length - 1, index + 1)]
        : event.key === 'ArrowUp'
          ? rows[Math.max(0, index - 1)]
          : event.key === 'Home'
            ? rows[0]
            : event.key === 'End'
              ? rows.at(-1)
              : undefined
    if (!target) return
    event.preventDefault()
    target.focus()
  }

  const filtering = view === 'all'
  const empty =
    view === 'favorites' && favorites.length === 0
      ? 'Ingen favoritter ennå. Trykk på stjernen ved en skrift for å legge den til.'
      : view === 'recent' && recent.length === 0
        ? 'Skrifter du tar i bruk, vises her.'
        : 'Ingen skrifter passer til søket.'

  return (
    <div className="font-picker" data-testid="font-picker">
      <div className="font-picker__controls">
      {header}
      <input
        type="search"
        className="input font-picker__search"
        placeholder="Søk etter skrift"
        aria-label={`Søk etter skrift. ${label}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        autoFocus={autoFocus}
        data-testid="font-search"
      />
      <div className="font-picker__views" role="group" aria-label="Utvalg">
        {VIEWS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={entry.id === view ? 'btn btn--sm btn--active' : 'btn btn--sm'}
            aria-pressed={entry.id === view}
            onClick={() => setView(entry.id)}
            data-testid={`font-view-${entry.id}`}
          >
            {entry.label}
            {entry.id === 'favorites' && favorites.length > 0 ? ` (${favorites.length})` : ''}
          </button>
        ))}
      </div>
      <div className="font-picker__filters">
        <select
          className="select select--sm"
          aria-label="Kategori"
          value={category}
          disabled={!filtering}
          onChange={(event) => setCategory(event.target.value)}
          data-testid="font-category"
        >
          <option value="">Alle kategorier</option>
          {FONT_CATEGORIES.map((entry) => (
            <option key={entry} value={entry}>
              {categoryLabel(entry)}
            </option>
          ))}
        </select>
        <select
          className="select select--sm"
          aria-label="Skriftsystem"
          value={subset}
          disabled={!filtering}
          onChange={(event) => setSubset(event.target.value)}
          data-testid="font-subset"
        >
          <option value="">Alle skriftsystemer</option>
          {FONT_SUBSETS.map((entry) => (
            <option key={entry} value={entry}>
              {subsetLabel(entry)}
            </option>
          ))}
        </select>
        <select
          className="select select--sm"
          aria-label="Sortering"
          value={sort}
          onChange={(event) => setSort(event.target.value as FontSort)}
          data-testid="font-sort"
        >
          <option value="popularity">Mest brukt</option>
          <option value="alphabetical">A–Å</option>
        </select>
      </div>
      <p className="font-picker__count" aria-live="polite">
        {fonts.length === 1 ? '1 skrift' : `${fonts.length.toLocaleString('nb-NO')} skrifter`}
      </p>
      {footer}
      </div>
      <ul
        ref={setList}
        className="font-picker__list"
        aria-label={label}
        onKeyDown={moveFocus}
        data-testid="font-list"
      >
        {fonts.slice(0, shown).map((font) => (
          <FontRow
            key={font.id}
            font={font}
            subset={view === 'all' ? subset : ''}
            selected={font.id === selectedId}
            favorite={favorites.includes(font.id)}
            pending={font.id === pendingId}
            busy={pendingId !== null}
            root={list}
            onPick={onPick}
            onToggleFavorite={toggleFavorite}
          />
        ))}
        {fonts.length === 0 && <li className="font-picker__empty">{empty}</li>}
        {shown < fonts.length && <li ref={sentinel} className="font-picker__more" aria-hidden />}
      </ul>
    </div>
  )
}

/* ------------------------------------------------------------------ *
 * Å ta et valg i bruk
 * ------------------------------------------------------------------ */

/**
 * Et skriftvalg tas i bruk først når nettleseren faktisk kan tegne skriften,
 * så fit måles mot den og ikke mot reservefonten (`ensureWebFonts`). En skrift
 * som ikke kan lastes, avvises og sies høyt. Et valg som ble tatt i bruk,
 * havner øverst i «Nylig brukt».
 */
/** Tegnene dekket i editoren tegner nå, med referansesidene (`deckCharacters`). */
function deckText(): string {
  const deck = useEditorStore.getState().presentation
  if (!deck) return ''
  return deckCharacters(deck, deckPages(deck, { citationStyle: useUserSettings.getState().citationStyle }))
}

export function useFontCommit() {
  const [pendingId, setPendingId] = useState<string | null>(null)

  const commit = useCallback(
    async (font: FontOption, current: string, apply: (stack: string) => void): Promise<boolean> => {
      // Et valg som fortsatt laster, tas bare i bruk om det ikke er forkastet
      // imens (`fontChoice.ts`) – heller ikke av et valg av skriften som står.
      const choice = beginFontChoice()
      if (font.stack === current) return true
      setPendingId(font.id)
      try {
        // Også tegnene dekket faktisk tegner, så fit måles mot dem. Fikk
        // teksten nye tegn mens skriften lastet, lastes de også før valget
        // tas i bruk; en fil som ikke kunne lastes, gjør valget mislykket.
        let text = deckText()
        do {
          const { failed } = await ensureWebFonts([font.stack], text)
          if (!choice.current()) return false
          if (failed.length > 0) {
            notify.error(
              `Skriften «${font.label}» kunne ikke lastes, så den kan ikke tas i bruk nå. Sjekk nettverket og prøv igjen.`,
            )
            return false
          }
          text = deckText()
        } while (!webFontsReady([font.stack], text))
        apply(font.stack)
        if (useUserSettings.getState().status === 'ready') {
          // Nylig brukt er en bekvemmelighet: et valg som ikke kunne huskes, står likevel.
          updateUserSettings(repository, (current) => ({
            recentFonts: withRecentFont(current.recentFonts, font.id),
          })).catch(() => {})
        }
        return true
      } finally {
        setPendingId((shown) => (shown === font.id ? null : shown))
      }
    },
    [],
  )

  return { pendingId, commit }
}
