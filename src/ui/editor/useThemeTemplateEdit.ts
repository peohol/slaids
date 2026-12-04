/**
 * Å endre en egen temamal (§ 15.4) i temaeditoren.
 *
 * En mal endres der temaer endres: malen brukes på presentasjonen som er åpen,
 * personen endrer temaet med temaeditoren som ellers og ser det i
 * forhåndsvisningen, og «Lagre i malen» skriver det som står, over malen –
 * sammen med nytt navn og ny synlighet. «Avbryt» setter presentasjonens tema
 * tilbake slik det var før malen ble åpnet.
 *
 * Tilstanden står i temaeditoren selv, ikke i listen over maler, så knappene
 * kan stå i dialogens bunn (alltid synlige mens man blar) og dialogen kan
 * spørre før den lukkes midt i en endring.
 *
 * Mens noe i temaeditoren fortsatt pågår – en logo lastes opp, en font
 * lastes, en annen mal tas i bruk – venter både «Lagre i malen» og «Avbryt»:
 * ellers ville malen bli lagret uten det som var på vei, eller presentasjonen
 * endret igjen etter at den var satt tilbake.
 *
 * Å ta en mal i bruk (`apply`), å starte en endring (`start`) og å lagre
 * (`save`) utelukker hverandre: bare én av dem pågår om gangen, uansett hvilken
 * fane eller komponent som startet den. Sperren står her, i økten rundt hele
 * editoren, og ikke i Maler-fanen, så den overlever et fanebytte.
 *
 * Mens endringen starter (malen tas i bruk, logoen kopieres) eller lagres,
 * står økten i en overgang (`settling`). Da kan den verken avbrytes eller
 * forlates: ellers kunne malen bli tatt i bruk etter at personen var gått, uten
 * å kunne lagres eller settes tilbake, eller dekket satt tilbake midt i en
 * lagring av malen.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ThemeTemplate, ThemeTemplateVisibility } from '../../domain/themeTemplate'
import { useEditorStore } from '../../state/store'
import { notify } from '../../state/toast'
import {
  applyThemeTemplateToOpenDeck,
  RESTORED_WITHOUT_LOGO,
  restoreTheme,
  retainRestoreLogo,
  themeRestorePoint,
  updateThemeTemplateFromDeck,
  type ThemeRestorePoint,
} from './themeTemplates'

/** Navnet temaet fra før malendringen holder logofilen sin under; se `retainRestoreLogo`. */
const EDIT_OWNER = 'theme-template-edit'

export const WAIT_MESSAGE = 'Vent litt: temaeditoren er ikke ferdig med forrige endring.'

export interface ThemeTemplateEditing {
  template: ThemeTemplate
  restore: ThemeRestorePoint
  name: string
  visibility: ThemeTemplateVisibility
}

export interface ThemeTemplateEdit {
  /** Malen som endres nå, med navnet og synligheten slik de står i skjemaet. */
  editing: ThemeTemplateEditing | null
  /** Sant mens endringen lagres. */
  pending: boolean
  /** Den sist lagrede malen, så listen kan hente seg inn og vise den. */
  saved: ThemeTemplate | null
  /** Sant mens noe i temaeditoren fortsatt endrer presentasjonen. */
  busy: boolean
  /** Sant mens endringen starter eller lagres: den kan da verken avbrytes eller forlates. */
  settling: boolean
  /** Malen som tas i bruk nå (også for å endres), eller `null`. */
  applying: string | null
  /** Sant når en mal kan tas i bruk eller endres nå: ingen annen maloperasjon pågår. */
  idle: boolean
  /** Ta malen i bruk på presentasjonen; `true` når den ble brukt. */
  apply: (template: ThemeTemplate) => Promise<boolean>
  /** Meld fra at et arbeid (`key`) pågår eller er ferdig. */
  busyWith: (key: string, busy: boolean) => void
  start: (template: ThemeTemplate) => Promise<void>
  change: (patch: Partial<Pick<ThemeTemplateEditing, 'name' | 'visibility'>>) => void
  /** `true` når endringen er avsluttet og presentasjonen satt tilbake. */
  cancel: () => boolean
  /** `true` når malen er lagret; ellers er den som før, og endringen pågår fortsatt. */
  save: () => Promise<boolean>
}

export function useThemeTemplateEdit(): ThemeTemplateEdit {
  const [editing, setEditing] = useState<ThemeTemplateEditing | null>(null)
  const [pending, setPending] = useState(false)
  const [saved, setSaved] = useState<ThemeTemplate | null>(null)
  const [applying, setApplying] = useState<{ id: string; editing: boolean } | null>(null)
  const [working, setWorking] = useState<ReadonlySet<string>>(() => new Set())
  /**
   * Én maloperasjon om gangen. En ref, ikke tilstand: to trykk i samme
   * øyeblikk ser begge den samme tilstanden, men ikke den samme ref-en.
   */
  const operation = useRef(false)
  const busy = working.size > 0 || applying !== null
  const settling = (applying?.editing ?? false) || pending
  const idle = applying === null && !pending

  /** Kjør `work` som den eneste maloperasjonen, eller svar `null` når en annen pågår. */
  const exclusive = useCallback(async <T,>(work: () => Promise<T>): Promise<T | null> => {
    if (operation.current) {
      notify.info(WAIT_MESSAGE)
      return null
    }
    operation.current = true
    try {
      return await work()
    } finally {
      operation.current = false
    }
  }, [])

  const busyWith = useCallback((key: string, on: boolean): void => {
    setWorking((current) => {
      if (current.has(key) === on) return current
      const next = new Set(current)
      if (on) next.add(key)
      else next.delete(key)
      return next
    })
  }, [])

  const start = useCallback(async (template: ThemeTemplate): Promise<void> => {
    const presentation = useEditorStore.getState().presentation
    if (!presentation || !template.own) return
    const restore = themeRestorePoint(presentation)
    await exclusive(async () => {
      setApplying({ id: template.id, editing: true })
      try {
        if ((await applyThemeTemplateToOpenDeck(template)) !== 'set') return
        setEditing({ template, restore, name: template.name, visibility: template.visibility })
      } finally {
        setApplying(null)
      }
    })
  }, [exclusive])

  const apply = useCallback(
    async (template: ThemeTemplate): Promise<boolean> =>
      (await exclusive(async () => {
        setApplying({ id: template.id, editing: false })
        try {
          return (await applyThemeTemplateToOpenDeck(template)) === 'set'
        } finally {
          setApplying(null)
        }
      })) ?? false,
    [exclusive],
  )

  const change = useCallback<ThemeTemplateEdit['change']>((patch) => {
    setEditing((current) => (current ? { ...current, ...patch } : current))
  }, [])

  // Temaet fra før malendringen holder logofilen sin hel så lenge endringen pågår.
  const restorePoint = editing?.restore ?? null
  useEffect(() => {
    retainRestoreLogo(EDIT_OWNER, restorePoint)
    return () => retainRestoreLogo(EDIT_OWNER, null)
  }, [restorePoint])

  const cancel = useCallback((): boolean => {
    if (busy || settling) {
      notify.info(WAIT_MESSAGE)
      return false
    }
    if (editing) {
      const outcome = restoreTheme(editing.restore)
      if (outcome === 'refused') {
        // Presentasjonen står som malen gjorde den; endringen pågår, så den kan prøves igjen eller lagres.
        notify.error('Temaet kunne ikke settes tilbake, så malendringen er ikke avbrutt.')
        return false
      }
      if (outcome === 'restored-without-logo') notify.info(RESTORED_WITHOUT_LOGO)
    }
    setEditing(null)
    return true
  }, [editing, busy, settling])

  const save = useCallback(async (): Promise<boolean> => {
    const presentation = useEditorStore.getState().presentation
    if (!editing || settling) return false
    if (busy) {
      notify.info(WAIT_MESSAGE)
      return false
    }
    if (presentation?.id !== editing.restore.presentationId) {
      notify.warning('En annen presentasjon ble åpnet, så malen ble ikke endret.')
      setEditing(null)
      return false
    }
    const done = await exclusive(async () => {
      setPending(true)
      try {
        const updated = await updateThemeTemplateFromDeck(editing.template, presentation, editing)
        notify.success(`Malen «${updated.name}» er oppdatert.`)
        setEditing(null)
        setSaved(updated)
        return true
      } catch (error) {
        notify.error(error instanceof Error && error.message ? error.message : 'Endringene kunne ikke lagres i malen.')
        return false
      } finally {
        setPending(false)
      }
    })
    return done ?? false
  }, [editing, settling, busy, exclusive])

  return { editing, pending, saved, busy, settling, applying: applying?.id ?? null, idle, busyWith, start, apply, change, cancel, save }
}
