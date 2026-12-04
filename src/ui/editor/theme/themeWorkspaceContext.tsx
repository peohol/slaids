/**
 * Det fanene i temaarbeidsflaten deler, uten å sende det gjennom hver gruppe.
 *
 * - Hvilket skall flaten tegnes i (stor skjerm eller kompakt), så en gruppe kan
 *   legges sammen på telefonen og stå åpen på stor skjerm.
 * - Endringen av en temamal som pågår (`useThemeTemplateEdit`). Den holdes av
 *   `ThemeWorkspaceScope` rundt hele editoren, ikke av flaten: å snu et
 *   nettbrett over grensen mellom skallene tegner flaten på nytt et annet sted,
 *   og en halvferdig malendring skal ikke forsvinne med det.
 * - `useThemeTask`: en gruppe som fortsatt endrer presentasjonen (en font som
 *   lastes, en logo som lastes opp) melder fra, så «Lagre i malen» venter på den.
 * - `useLeaveTheme`: én regel for alle veier ut av en malendring – å lukke
 *   flaten og å gå tilbake til biblioteket. Mens en mal endres, spørres det
 *   først om endringen skal lagres i malen eller settes tilbake. Mens den
 *   starter eller lagres, venter utgangen. Ellers går personen rett ut.
 */

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { notify } from '../../../state/toast'
import { WAIT_MESSAGE, useThemeTemplateEdit, type ThemeTemplateEdit } from '../useThemeTemplateEdit'
import { useThemeWorkspace, type ThemeShell } from './themeWorkspaceStore'

const ShellContext = createContext<ThemeShell>('desktop')
const EditContext = createContext<ThemeTemplateEdit | null>(null)
/** Gå ut av en malendring, og gjør `then` når det er gjort. */
type LeaveTheme = (then: () => void) => void
const LeaveContext = createContext<LeaveTheme | null>(null)

/** Rundt hele editoren: holder malendringen mens skallene byttes. */
export function ThemeWorkspaceScope({ children }: { children: ReactNode }) {
  const edit = useThemeTemplateEdit()
  // En lagret mal kan ha byttet synlighet: Maler-fanen viser den listen malen
  // nå står i, også om fanen ikke var åpen da den ble lagret.
  useEffect(() => {
    if (edit.saved) useThemeWorkspace.getState().setTemplateList(edit.saved.visibility)
  }, [edit.saved])

  // Hvor personen skal når malendringen er avsluttet; `null` når ingen spør.
  const [leaving, setLeaving] = useState<{ then: () => void } | null>(null)
  const { editing, settling, save, cancel } = edit
  const leave = useCallback<LeaveTheme>(
    (then) => {
      if (settling) notify.info(WAIT_MESSAGE)
      else if (editing) setLeaving({ then })
      else then()
    },
    [editing, settling],
  )
  // Lagring og tilbakesetting venter selv på arbeid som pågår (en skrift som
  // lastes, en logo som lastes opp) og sier fra; da står personen der de var.
  const finish = async (keep: boolean): Promise<void> => {
    const then = leaving?.then
    setLeaving(null)
    if (!then || !(keep ? await save() : cancel())) return
    then()
  }

  return (
    <EditContext.Provider value={edit}>
      <LeaveContext.Provider value={leave}>
        {children}
        <ConfirmDialog
          open={leaving !== null && editing !== null}
          title="Lagre endringene i malen?"
          message={
            editing
              ? `Du har endret malen «${editing.template.name}». «Ikke lagre» setter presentasjonen tilbake slik den var.`
              : ''
          }
          confirmLabel="Lagre i malen"
          confirmTone="primary"
          alternativeLabel="Ikke lagre"
          cancelLabel="Fortsett å endre"
          onConfirm={() => void finish(true)}
          onAlternative={() => void finish(false)}
          onCancel={() => setLeaving(null)}
        />
      </LeaveContext.Provider>
    </EditContext.Provider>
  )
}

/** Gå ut av temaet (lukke flaten, forlate editoren) etter den felles regelen. */
export function useLeaveTheme(): LeaveTheme {
  const leave = useContext(LeaveContext)
  if (!leave) throw new Error('useLeaveTheme brukt utenfor ThemeWorkspaceScope')
  return leave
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

let taskCount = 0

/**
 * Kjør et arbeid som endrer presentasjonen (en skrift som lastes, en logo som
 * lastes opp), og meld fra at temaet er opptatt til arbeidet er ferdig. Det
 * gjelder også om gruppen som startet det, forsvinner underveis – personen kan
 * bytte fane mens en skrift lastes – så «Lagre i malen» venter uansett på det.
 */
export function useThemeTask(): <T>(work: Promise<T>) => Promise<T> {
  const { busyWith } = useThemeEdit()
  return useCallback(
    async <T,>(work: Promise<T>): Promise<T> => {
      const key = `task-${++taskCount}`
      busyWith(key, true)
      try {
        return await work
      } finally {
        busyWith(key, false)
      }
    },
    [busyWith],
  )
}
