/**
 * Menyen til en oppføring i filmstripen – en slide eller et nøkkelbilde – slik
 * den nås uten knappen sin: høyreklikk, Shift+F10 og menytasten, og Delete for
 * det menyen kaller «Slett». Gir egenskapene som settes på oppføringen.
 */

import { useRef } from 'react'
import { anchorInside, useContextMenu, type MenuEntry } from '../components/contextMenu'

/** One entry's menu: for its button, and at a place. */
export interface EntryMenu {
  /** Which menu this is, so its button can say whether it is the one open. */
  owner: string
  title: string
  entries: () => MenuEntry[]
  /** Slett oppføringen fra tastaturet – eller si hvorfor den ikke kan slettes. */
  remove: () => void
}

/** Delete, eller Backspace, som er slettetasten på en Mac, uten modifikatortaster. */
function isDeleteKey(event: React.KeyboardEvent): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false
  return event.key === 'Delete' || event.key === 'Backspace'
}

export function useEntryMenu(menu: EntryMenu) {
  const openMenu = useContextMenu((state) => state.open)
  /** What last pressed the entry — see the context menu below. */
  const pressedBy = useRef('mouse')
  const open = (anchor: { x: number; y: number }, keyboard: boolean): void =>
    openMenu({ anchor, title: menu.title, entries: menu.entries(), keyboard, owner: menu.owner })

  return {
    // The entry's own menu, wherever on it it is asked for. The editor's
    // Shift+F10 leaves an entry to these handlers — see `EditorView`.
    'data-page-menu': '',
    onPointerDownCapture: (event: React.PointerEvent) => {
      pressedBy.current = event.pointerType
    },
    onContextMenu: (event: React.MouseEvent) => {
      event.preventDefault()
      // A finger resting on an entry is picking it up to move it, and the
      // browser reports that same press as a context menu too: there the press
      // keeps its meaning, and the menu is the visible button's.
      if (pressedBy.current === 'touch') return
      open({ x: event.clientX, y: event.clientY }, false)
    },
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault()
        open(anchorInside(event.currentTarget), true)
        return
      }
      if (isDeleteKey(event)) {
        event.preventDefault()
        if (!event.repeat) menu.remove()
      }
    },
  }
}
