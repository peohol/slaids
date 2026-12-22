/**
 * Temaarbeidsflatens tilstand (§ 15.6 A): hvilken fane som vises, hvor høy den
 * er, om den er foldet ut, om eksempelskjermen vises – og temaet slik det var da
 * presentasjonen ble åpnet.
 *
 * Flaten står alltid nederst i editoren, sammenfoldet til fanerekken som
 * utgangspunkt, og kan ikke lukkes helt. Den foldes ut på to måter:
 *
 * - **Kikk** (`peeking`): pekeren over en sammenfoldet flate folder den ut over
 *   sliden, og den folder seg sammen igjen når pekeren går ut. Personen kan slå
 *   dette av (`hoverOpens`), og valget huskes.
 * - **Fast** (`expand`): et trykk på en fane, på utfoldingsknappen eller et drag
 *   i høydehåndtaket. Da står flaten åpen og tar plass fra sliden til personen
 *   folder den sammen selv.
 *
 * Alt her er brukergrensesnitt, aldri dokumentdata. Det står i en egen liten
 * butikk i stedet for i komponenten som tegner flaten, fordi flaten tegnes av
 * to forskjellige skall (stor skjerm og kompakt), og å snu et nettbrett over
 * grensen mellom dem bytter skallet. Det personen valgte – fane, høyde,
 * sammenfoldet panel – skal overleve det byttet, og overleve at personen blar
 * til en annen slide.
 *
 * Sist valgte fane og om pekeren folder flaten ut, huskes mellom økter som
 * UI-preferanser (`prefs.ts`); høyden huskes per skall, siden en høyde som
 * passer en stor skjerm ikke passer en telefon. Eksemplet hører til den
 * utfoldede flaten: det er skjult når en presentasjon åpnes og når flaten
 * folder seg sammen, så en sammenfoldet flate aldri dekker sliden.
 */

import { create } from 'zustand'
import type { ThemeTemplateVisibility } from '../../../domain/themeTemplate'
import type { Presentation } from '../../../domain/types'
import { readPref, writePref } from '../../../state/prefs'
import { useEditorStore } from '../../../state/store'
import { cancelFontChoices } from '../fontChoice'
import { retainRestoreLogo, themeRestorePoint, type ThemeRestorePoint } from '../themeTemplates'
import { keyframesEnabled } from '../keyframes/keyframesEnabled'
import { isThemeTab, type ThemeTabId } from './themeTabs'

/** Hvilket av de to skallene flaten tegnes i. Høyde og eksempel huskes per skall. */
export type ThemeShell = 'desktop' | 'compact'

/**
 * Hva bunnflaten viser (§ 24.1 I, § 24.2 J): temaet, eller det sliden går
 * gjennom når den presenteres – nøkkelbildene, eller presentasjonstrinnene så
 * lenge nøkkelbildene er bak bryteren sin. De deler én flate – samme høyde,
 * sammenfolding og kikk – og ett er åpent om gangen. Valget huskes mellom
 * økter som en UI-preferanse.
 */
const SURFACES = {
  theme: { id: 'theme', label: 'Tema', icon: 'palette', show: 'Vis temavalgene' },
  steps: { id: 'steps', label: 'Presentasjonstrinn', icon: 'steps', show: 'Vis presentasjonstrinnene' },
  keyframes: { id: 'keyframes', label: 'Nøkkelbilder', icon: 'steps', show: 'Vis nøkkelbildene' },
} as const

export type BottomSurface = keyof typeof SURFACES

/** Flatene personen kan velge mellom. */
export function bottomSurfaces() {
  return [SURFACES.theme, keyframesEnabled() ? SURFACES.keyframes : SURFACES.steps]
}

function readSurface(): BottomSurface {
  const stored = readPref<unknown>('bottomWorkspace.surface', 'theme')
  return bottomSurfaces().find((surface) => surface.id === stored)?.id ?? 'theme'
}

/** Høyden flaten åpner med før personen har valgt en selv, i CSS-piksler. */
export const DEFAULT_WORKSPACE_HEIGHT: Record<ThemeShell, number> = { desktop: 300, compact: 320 }

/**
 * Den laveste høyden flaten kan dras til uten å være sammenfoldet: fanerekken
 * og én rad med kontroller. Lavere enn dette er sammenfolding, som har sin egen
 * knapp.
 */
export const MIN_WORKSPACE_HEIGHT = 160

/**
 * Hvor mye av høyden over flaten gjeldende slide alltid beholder. Flaten kan
 * ikke dras så høyt at sliden blir et frimerke; sliden skal fortsatt være det
 * man ser endringene på.
 */
export const MIN_STAGE_SHARE = 0.3

/**
 * Høyden flaten faktisk får: personens ønske, men aldri lavere enn
 * minstehøyden og aldri så høy at sliden over får mindre enn sin andel av
 * plassen. `room` er høyden flaten og sliden deler.
 *
 * Er det ikke plass til begge minstekravene (et svært lavt vindu), vinner
 * flaten sin minstehøyde: uten den kan ingenting i den brukes.
 */
export function clampWorkspaceHeight(wanted: number, room: number): number {
  const max = Math.max(MIN_WORKSPACE_HEIGHT, Math.floor(room * (1 - MIN_STAGE_SHARE)))
  return Math.round(Math.min(Math.max(wanted, MIN_WORKSPACE_HEIGHT), max))
}

function readTab(): ThemeTabId {
  const stored = readPref<unknown>('themeWorkspace.tab', 'templates')
  return isThemeTab(stored) ? stored : 'templates'
}

function readHeights(): Record<ThemeShell, number> {
  const stored = readPref<Partial<Record<ThemeShell, unknown>>>('themeWorkspace.height', {})
  const pick = (shell: ThemeShell): number => {
    const value = stored[shell]
    return typeof value === 'number' && Number.isFinite(value) ? value : DEFAULT_WORKSPACE_HEIGHT[shell]
  }
  return { desktop: pick('desktop'), compact: pick('compact') }
}

function readHoverOpens(): boolean {
  return readPref<unknown>('themeWorkspace.hover', true) !== false
}

export interface ThemeWorkspaceState {
  /** Om flaten hører til en presentasjon som er åpen i editoren. */
  open: boolean
  /** Hva flaten viser. */
  surface: BottomSurface
  tab: ThemeTabId
  /** Sammenfoldet: bare fanerekken vises. Flaten kan ikke lukkes helt. */
  collapsed: boolean
  /** Foldet ut av pekeren over den, over sliden; foldes sammen når pekeren går ut. */
  peeking: boolean
  /** Om pekeren over en sammenfoldet flate folder den ut. Huskes mellom økter. */
  hoverOpens: boolean
  height: Record<ThemeShell, number>
  /** Om eksempelskjermen vises. Skjult når en presentasjon åpnes og når flaten foldes sammen. */
  example: Record<ThemeShell, boolean>
  /** Grupper personen har lagt sammen på kompakt flate, etter gruppens id. */
  closedGroups: ReadonlySet<string>
  /**
   * Temaet, forsidens farger og logoen da presentasjonen ble åpnet – det «Vis
   * opprinnelig» viser og «Gjenopprett» setter tilbake.
   */
  origin: ThemeRestorePoint | null
  /** Om «Vis opprinnelig» er trykket inn. Se `ThemeWorkspace` for når det gjelder. */
  showingOrigin: boolean
  /** Hvilken malliste Maler-fanen viser; står til personen bytter, også når fanen byttes. */
  templateList: ThemeTemplateVisibility

  /** Knytt flaten til presentasjonen som nettopp ble åpnet; `expanded` for et nytt dekk. */
  attach: (presentation: Presentation, expanded?: boolean) => void
  /** Editoren lukkes: flaten hører ikke lenger til noen presentasjon. */
  detach: () => void
  /** Bytt hva flaten viser; å velge er å be om å se, så den foldes ut. */
  setSurface: (surface: BottomSurface) => void
  setTab: (tab: ThemeTabId) => void
  /** Fold ut og la den stå. */
  expand: () => void
  /** Fold sammen til fanerekken. */
  collapse: () => void
  /** Pekeren kom inn over flaten. */
  peek: () => void
  /** Pekeren gikk ut av flaten. */
  unpeek: () => void
  /** Slå av eller på at pekeren folder flaten ut. Slått av under et kikk, blir flaten stående. */
  setHoverOpens: (on: boolean) => void
  setHeight: (shell: ThemeShell, height: number) => void
  /** Vis eller skjul eksemplet. Å vise det folder flaten ut og lar den stå. */
  setExample: (shell: ThemeShell, visible: boolean) => void
  toggleGroup: (id: string) => void
  setShowingOrigin: (showing: boolean) => void
  setTemplateList: (list: ThemeTemplateVisibility) => void
}

/** Navnet temaet fra åpningen holder logofilen sin under; se `retainRestoreLogo`. */
const ORIGIN_OWNER = 'theme-origin'

const NO_EXAMPLE: Record<ThemeShell, boolean> = { desktop: false, compact: false }
/** Fast utfoldet. */
const UNFOLDED = { collapsed: false, peeking: false } as const
/** Sammenfoldet til fanerekken; eksemplet følger med ned. */
const FOLDED = { collapsed: true, peeking: false, example: NO_EXAMPLE } as const

export const useThemeWorkspace = create<ThemeWorkspaceState>((set, get) => ({
  open: false,
  surface: readSurface(),
  tab: readTab(),
  collapsed: true,
  peeking: false,
  hoverOpens: readHoverOpens(),
  height: readHeights(),
  example: NO_EXAMPLE,
  closedGroups: new Set(),
  origin: null,
  showingOrigin: false,
  templateList: 'private',

  attach: (presentation, expanded = false) => {
    // Et skriftvalg som venter, hørte til et annet dekk.
    cancelFontChoices()
    const origin = themeRestorePoint(presentation)
    retainRestoreLogo(ORIGIN_OWNER, origin)
    set({
      open: true,
      ...(expanded ? UNFOLDED : FOLDED),
      origin,
      showingOrigin: false,
    })
  },
  detach: () => {
    // Det opprinnelige temaet er bare et utkast på skjermen; det skal ikke bli stående.
    if (get().showingOrigin) useEditorStore.getState().showPreview(null)
    // Et skriftvalg som fortsatt laster, er avbrutt når editoren lukkes.
    cancelFontChoices()
    retainRestoreLogo(ORIGIN_OWNER, null)
    set({ open: false, ...FOLDED, origin: null, showingOrigin: false })
  },
  setSurface: (surface) => {
    writePref('bottomWorkspace.surface', surface)
    // Eksemplet hører til temaet; det står ikke igjen over noe annet.
    set({ surface, ...UNFOLDED, ...(surface === 'theme' ? {} : { example: NO_EXAMPLE }) })
  },
  setTab: (tab) => {
    writePref('themeWorkspace.tab', tab)
    // Å velge en fane er å be om å se den, og å la den stå – på temaet.
    writePref('bottomWorkspace.surface', 'theme')
    set({ tab, surface: 'theme', ...UNFOLDED })
  },
  expand: () => set(UNFOLDED),
  collapse: () => set(FOLDED),
  peek: () => {
    const state = get()
    if (state.collapsed && state.hoverOpens) set({ collapsed: false, peeking: true })
  },
  unpeek: () => {
    if (get().peeking) set(FOLDED)
  },
  setHoverOpens: (hoverOpens) => {
    writePref('themeWorkspace.hover', hoverOpens)
    // Slått av mens pekeren har flaten ute: den blir stående, og personen
    // folder den sammen selv – slik det nå skal være.
    set(!hoverOpens && get().peeking ? { hoverOpens, ...UNFOLDED } : { hoverOpens })
  },
  setHeight: (shell, height) => {
    const next = { ...get().height, [shell]: height }
    writePref('themeWorkspace.height', next)
    set({ height: next })
  },
  setExample: (shell, visible) =>
    set({ example: { ...get().example, [shell]: visible }, ...(visible ? { ...UNFOLDED, surface: 'theme' } : {}) }),
  toggleGroup: (id) => {
    const next = new Set(get().closedGroups)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    set({ closedGroups: next })
  },
  setShowingOrigin: (showingOrigin) => set({ showingOrigin }),
  setTemplateList: (templateList) => set({ templateList }),
}))
