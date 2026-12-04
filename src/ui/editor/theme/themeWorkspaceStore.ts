/**
 * Temaarbeidsflatens tilstand (§ 15.6 A): om den er åpen, hvilken fane som
 * vises, hvor høy den er, om eksempelskjermen vises – og temaet slik det var da
 * arbeidsflaten ble åpnet.
 *
 * Alt her er brukergrensesnitt, aldri dokumentdata. Det står i en egen liten
 * butikk i stedet for i komponenten som tegner flaten, fordi flaten tegnes av
 * to forskjellige skall (stor skjerm og kompakt), og å snu et nettbrett over
 * grensen mellom dem bytter skallet. Det personen valgte – fane, høyde,
 * sammenfoldet panel – skal overleve det byttet, og overleve at personen blar
 * til en annen slide.
 *
 * Sist valgte fane og om eksemplet vises, huskes også mellom økter som
 * UI-preferanser (`prefs.ts`); høyden huskes per skall, siden en høyde som
 * passer en stor skjerm ikke passer en telefon.
 */

import { create } from 'zustand'
import type { ThemeTemplateVisibility } from '../../../domain/themeTemplate'
import type { Presentation } from '../../../domain/types'
import { readPref, writePref } from '../../../state/prefs'
import { useEditorStore } from '../../../state/store'
import { cancelFontChoices } from '../fontChoice'
import { themeRestorePoint, type ThemeRestorePoint } from '../themeTemplates'
import { isThemeTab, type ThemeTabId } from './themeTabs'

/** Hvilket av de to skallene flaten tegnes i. Høyde og eksempel huskes per skall. */
export type ThemeShell = 'desktop' | 'compact'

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

/** Eksemplet vises som utgangspunkt på stor skjerm, men ikke på kompakt (§ 15.6 A). */
function readExample(): Record<ThemeShell, boolean> {
  const stored = readPref<Partial<Record<ThemeShell, unknown>>>('themeWorkspace.example', {})
  return {
    desktop: typeof stored.desktop === 'boolean' ? stored.desktop : true,
    compact: typeof stored.compact === 'boolean' ? stored.compact : false,
  }
}

export interface ThemeWorkspaceState {
  open: boolean
  tab: ThemeTabId
  /** Sammenfoldet: bare fanerekken vises. Ikke det samme som lukket. */
  collapsed: boolean
  height: Record<ThemeShell, number>
  example: Record<ThemeShell, boolean>
  /** Grupper personen har lagt sammen på kompakt flate, etter gruppens id. */
  closedGroups: ReadonlySet<string>
  /**
   * Temaet, forsidens farger og logoen da flaten ble åpnet – det «Vis
   * opprinnelig» viser. Hver åpning tar et nytt bilde.
   */
  origin: ThemeRestorePoint | null
  /** Om «Vis opprinnelig» er trykket inn. Se `ThemeWorkspace` for når det gjelder. */
  showingOrigin: boolean
  /** Hvilken malliste Maler-fanen viser; står til personen bytter, også når fanen byttes. */
  templateList: ThemeTemplateVisibility

  /** Åpne flaten over denne presentasjonen, eller folde den ut om den allerede er åpen. */
  openFor: (presentation: Presentation) => void
  close: () => void
  setTab: (tab: ThemeTabId) => void
  setCollapsed: (collapsed: boolean) => void
  setHeight: (shell: ThemeShell, height: number) => void
  setExample: (shell: ThemeShell, visible: boolean) => void
  toggleGroup: (id: string) => void
  setShowingOrigin: (showing: boolean) => void
  setTemplateList: (list: ThemeTemplateVisibility) => void
}

export const useThemeWorkspace = create<ThemeWorkspaceState>((set, get) => ({
  open: false,
  tab: readTab(),
  collapsed: false,
  height: readHeights(),
  example: readExample(),
  closedGroups: new Set(),
  origin: null,
  showingOrigin: false,
  templateList: 'private',

  openFor: (presentation) => {
    const state = get()
    // Allerede åpen over samme presentasjon: bare fold den ut. Bildet av
    // opprinnelig tema er fra da den ble åpnet, ikke fra nå.
    if (state.open && state.origin?.presentationId === presentation.id) {
      if (state.collapsed) set({ collapsed: false })
      return
    }
    // Et skriftvalg som venter, hørte til forrige åpning eller et annet dekk.
    cancelFontChoices()
    set({ open: true, collapsed: false, origin: themeRestorePoint(presentation), showingOrigin: false })
  },
  close: () => {
    // Det opprinnelige temaet er bare et utkast på skjermen; det skal ikke bli stående etter lukking.
    if (get().showingOrigin) useEditorStore.getState().showPreview(null)
    // Et skriftvalg som fortsatt laster, er avbrutt når flaten lukkes.
    cancelFontChoices()
    set({ open: false, origin: null, showingOrigin: false })
  },
  setTab: (tab) => {
    writePref('themeWorkspace.tab', tab)
    // Å velge en fane i en sammenfoldet flate er å be om å se den.
    set({ tab, collapsed: false })
  },
  setCollapsed: (collapsed) => set({ collapsed }),
  setHeight: (shell, height) => {
    const next = { ...get().height, [shell]: height }
    writePref('themeWorkspace.height', next)
    set({ height: next })
  },
  setExample: (shell, visible) => {
    const next = { ...get().example, [shell]: visible }
    writePref('themeWorkspace.example', next)
    set({ example: next })
  },
  toggleGroup: (id) => {
    const next = new Set(get().closedGroups)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    set({ closedGroups: next })
  },
  setShowingOrigin: (showingOrigin) => set({ showingOrigin }),
  setTemplateList: (templateList) => set({ templateList }),
}))
