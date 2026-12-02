/**
 * Prototypens skall: toppfelt med modusvalg, stor forhåndsvisning og
 * innstillingspanel.
 */

import { useEffect } from 'react'
import { Segmented } from './controls'
import { Panel } from './Panel'
import { Preview } from './Preview'
import { useStore, type Mode } from './store'

const MODES: { id: Mode; label: string }[] = [
  { id: 'static', label: 'Statisk' },
  { id: 'animated', label: 'Animert' },
]

/** Hvor lenge en melding vises. */
const NOTICE_MS = 5000

function Notice() {
  const notice = useStore((s) => s.notice)
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => useStore.setState((s) => (s.notice?.id === notice.id ? { notice: null } : s)), NOTICE_MS)
    return () => clearTimeout(id)
  }, [notice])
  if (!notice) return null
  return (
    <div className={`notice is-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
      {notice.text}
    </div>
  )
}

export function App() {
  const mode = useStore((s) => s.mode)
  const setMode = useStore((s) => s.setMode)
  return (
    <div className="app">
      <header className="topbar">
        <h1>
          Mesh-gradienter <span className="badge">prototype</span>
        </h1>
        <Segmented label="Modus" options={MODES} value={mode} onChange={setMode} />
      </header>
      <main className="workspace">
        <Preview />
        <Panel />
      </main>
      <Notice />
    </div>
  )
}
