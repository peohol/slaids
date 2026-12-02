/**
 * Lokal lagring av gradienter i nettleseren (localStorage). Bare for
 * prototypen: definisjonene er små JSON-tekster. Hver lesing kontrolleres med
 * samme regler som import, så en ødelagt oppføring aldri lastes.
 */

import { parseDocument, serializeDocument, type MeshGradientDocument } from '../../../../src/domain/mesh'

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

export type SaveResult =
  | { ok: true; replaced: boolean }
  | { ok: false; error: string }

/**
 * Lagrer gradienten. En lagret gradient identifiseres av navn *og* type, så
 * en statisk og en animert variant med samme navn kan finnes samtidig. Finnes
 * samme navn og type fra før, erstattes den (`replaced`). Definisjonen
 * kontrolleres med samme regler som ved åpning, så det lagrede alltid kan
 * åpnes igjen.
 */
export function saveGradient(doc: MeshGradientDocument): SaveResult {
  const json = serializeDocument(doc)
  const check = parseDocument(json)
  if (!check.ok) return { ok: false, error: `Gradienten kan ikke lagres: ${check.error}` }
  const animated = doc.animation !== null
  const same = (g: SavedGradient) => g.name === doc.name && g.animated === animated
  const existing = listSaved()
  const list = existing.filter((g) => !same(g))
  list.unshift({
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: doc.name,
    savedAt: new Date().toISOString(),
    animated,
    json,
  })
  if (!write(list)) return { ok: false, error: 'Nettleseren tillot ikke lagring her.' }
  return { ok: true, replaced: existing.some(same) }
}

export function deleteSaved(id: string): boolean {
  return write(listSaved().filter((g) => g.id !== id))
}

export function loadSaved(entry: SavedGradient) {
  return parseDocument(entry.json)
}
