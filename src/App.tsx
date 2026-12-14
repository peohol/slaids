import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { LibraryView, type OpenOptions } from './ui/library/LibraryView'
import { EditorView } from './ui/editor/EditorView'
import { AuthGate } from './ui/auth/AuthGate'
import { Toaster } from './ui/components/Toaster'
import { TooltipProvider } from './ui/components/Tooltip'
import { AssetSourceProvider } from './state/assetSource'
import { repositoryAssetSource } from './state/assetSources'
import { useEditorStore } from './state/store'
import { readWorkPosition, startWorkPositionWriter } from './state/workPosition'
import { LIBRARY_POSITION } from './domain/workPosition'
import { useSessionStore } from './state/session'
import { loadAutocorrect } from './state/autocorrect'
import { loadUserSettings } from './state/userSettings'
import { watchAppVersion } from './state/appVersion'
import { repository } from './persistence/activeRepository'

/** Presentasjonen editoren har åpen, og hvordan den ble åpnet. */
interface OpenTarget {
  id: string
  /**
   * Om temaeditoren skal åpnes straks dekket er lastet. Bare et nettopp
   * opprettet dekk ber om det, og bare for denne åpningen: valget lagres ikke,
   * så en omlasting åpner dekket slik det ellers åpnes.
   */
  openTheme: boolean
  /** Satt når appen fortsetter der brukeren sist var (§ 21, «Arbeidsposisjon»). */
  resumeAt?: { slideId: string | null }
}

function Workspace({ userId }: { userId: string | null }) {
  // The rules are the signed-in user's; the workspace is remounted per user.
  useEffect(() => {
    void loadAutocorrect()
    void loadUserSettings(repository, userId)
  }, [userId])

  const [writer] = useState(() => startWorkPositionWriter(repository, userId))
  useEffect(() => () => writer.cancel(), [writer])

  /** `undefined` til arbeidsposisjonen er lest; `null` er biblioteket. */
  const [target, setTarget] = useState<OpenTarget | null | undefined>(undefined)
  useEffect(() => {
    let cancelled = false
    void readWorkPosition(repository, userId).then((position) => {
      if (cancelled) return
      setTarget(
        position.surface === 'presentation'
          ? { id: position.presentationId, openTheme: false, resumeAt: { slideId: position.slideId } }
          : null,
      )
    })
    return () => {
      cancelled = true
    }
  }, [userId])

  // Mens en presentasjon er åpen, følger posisjonen sliden editoren viser – også
  // den første, så å åpne er å lagre hvor man er.
  const openId = target?.id ?? null
  useEffect(() => {
    if (!openId) return
    return useEditorStore.subscribe(({ presentation, currentSlideId }) => {
      if (presentation?.id !== openId) return
      writer.remember({ surface: 'presentation', presentationId: openId, slideId: currentSlideId })
    })
  }, [openId, writer])

  const open = useCallback((id: string, options: OpenOptions = {}) => {
    setTarget({ id, openTheme: options.openTheme ?? false })
  }, [])

  const close = useCallback(() => {
    writer.remember(LIBRARY_POSITION)
    setTarget(null)
  }, [writer])

  if (target === undefined) return <div className="editor-loading">Laster …</div>
  return target ? (
    <EditorView
      // Nøkkelen gir en ny editor per presentasjon, så ingenting fra den forrige
      // (dialoger, valg, autosave) følger med når editoren bytter til en kopi.
      key={target.id}
      presentationId={target.id}
      onClose={close}
      onOpen={open}
      openThemeOnLoad={target.openTheme}
      resumeAt={target.resumeAt}
    />
  ) : (
    <LibraryView onOpen={open} />
  )
}

/**
 * Everything a private page is mounted inside, without being the workspace.
 *
 * The workspace is one private page; the OAuth consent screen is another, and
 * it is a page a user arrives at mid-flow from an application that sent them
 * here. Both need the same things around them — the gate, the toaster, the
 * asset source, tooltips — and neither should have to know that. What the
 * consent screen must *not* get is `Workspace`, which starts loading the
 * library the moment it mounts.
 */
export function PrivatePage({ children }: { children: ReactNode }) {
  // En fane som står åpen over en ny utrulling, får vite det (sak #261).
  useEffect(() => watchAppVersion(), [])
  return (
    <TooltipProvider>
      {/*
       * The private workspace reads pictures through the repository, and it says
       * so here rather than relying on a default: the shared view is mounted
       * under the public source instead, and the headless preview under one that
       * already holds the bytes. Which store a renderer reaches is a fact about
       * where it hangs, never a branch inside it.
       */}
      <AssetSourceProvider value={repositoryAssetSource}>
        <AuthGate>{children}</AuthGate>
      </AssetSourceProvider>
      <Toaster />
    </TooltipProvider>
  )
}

export default function App() {
  // Signing out remounts the workspace from scratch, so nothing the previous
  // user had open survives as React state.
  const userId = useSessionStore((state) => state.userId)

  return (
    <PrivatePage>
      <Workspace key={userId ?? 'local'} userId={userId} />
    </PrivatePage>
  )
}
