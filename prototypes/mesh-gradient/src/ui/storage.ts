/**
 * Lokal lagring av gradienter i nettleseren (localStorage). Bare for
 * prototypen: definisjonene er små JSON-tekster. Hver lesing kontrolleres med
 * samme regler som import, så en ødelagt oppføring aldri lastes.
 */

import { parseDocument, serializeDocument, type MeshGradientDocument } from '../engine'

const KEY = 'slaids-mesh-gradient-prototype:v1'

export interface SavedGradient {
  id: string
  name: string
  savedAt: string
  animated: boolean
  json: string
}

export function listSaved(): SavedGradient[] {
  try {
    const raw = localStorage.getItem(KEY)
    const list = raw ? (JSON.parse(raw) as SavedGradient[]) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function write(list: SavedGradient[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

/** Lagrer (eller overskriver en med samme navn). Returnerer false hvis nettleseren nekter. */
export function saveGradient(doc: MeshGradientDocument): boolean {
  const list = listSaved().filter((g) => g.name !== doc.name)
  list.unshift({
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: doc.name,
    savedAt: new Date().toISOString(),
    animated: doc.animation !== null,
    json: serializeDocument(doc),
  })
  return write(list)
}

export function deleteSaved(id: string): boolean {
  return write(listSaved().filter((g) => g.id !== id))
}

export function loadSaved(entry: SavedGradient) {
  return parseDocument(entry.json)
}
