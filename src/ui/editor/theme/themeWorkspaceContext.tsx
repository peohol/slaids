/**
 * Det fanene i temaarbeidsflaten deler, uten å sende det gjennom hver gruppe.
 *
 * - Hvilket skall flaten tegnes i (stor skjerm eller kompakt), så en gruppe kan
 *   legges sammen på telefonen og stå åpen på stor skjerm.
 * - Endringen av en temamal som pågår (`useThemeTemplateEdit`). Den holdes av
 *   `ThemeWorkspaceScope` rundt hele editoren, ikke av flaten: å snu et
 *   nettbrett over grensen mellom skallene tegner flaten på nytt et annet sted,
 *   og en halvferdig malendring skal ikke forsvinne med det.
 * - `useThemeBusy`: en gruppe som fortsatt endrer presentasjonen (en font som
 *   lastes, en logo som lastes opp) melder fra, så «Lagre i malen» venter på den.
 */

import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { useThemeTemplateEdit, type ThemeTemplateEdit } from '../useThemeTemplateEdit'
import { useThemeWorkspace, type ThemeShell } from './themeWorkspaceStore'

const ShellContext = createContext<ThemeShell>('desktop')
const EditContext = createContext<ThemeTemplateEdit | null>(null)

/** Rundt hele editoren: holder malendringen mens skallene byttes. */
export function ThemeWorkspaceScope({ children }: { children: ReactNode }) {
  const edit = useThemeTemplateEdit()
  // En lagret mal kan ha byttet synlighet: Maler-fanen viser den listen malen
  // nå står i, også om fanen ikke var åpen da den ble lagret.
  useEffect(() => {
    if (edit.saved) useThemeWorkspace.getState().setTemplateList(edit.saved.visibility)
  }, [edit.saved])
  return <EditContext.Provider value={edit}>{children}</EditContext.Provider>
}

/** Rundt flaten: hvilket skall den tegnes i. */
export function ThemeShellProvider({ shell, children }: { shell: ThemeShell; children: ReactNode }) {
  return <ShellContext.Provider value={shell}>{children}</ShellContext.Provider>
}

export function useThemeShell(): ThemeShell {
  return useContext(ShellContext)
}

export function useThemeEdit(): ThemeTemplateEdit {
  const edit = useContext(EditContext)
  if (!edit) throw new Error('useThemeEdit brukt utenfor ThemeWorkspaceScope')
  return edit
}

/** Meld fra at noe i en gruppe fortsatt endrer presentasjonen (`key` er gruppens eget navn). */
export function useThemeBusy(key: string, busy: boolean): void {
  const { busyWith } = useThemeEdit()
  useEffect(() => {
    busyWith(key, busy)
    return () => busyWith(key, false)
  }, [busyWith, key, busy])
}
