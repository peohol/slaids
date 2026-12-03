/**
 * Rutenettet, knutepunktene og håndtakene oppå gradienten, og alt som kan
 * dras med mus eller finger.
 *
 * Tegningen og treffreglene er Slaids' egne (`src/ui/mesh/MeshOverlay.tsx`),
 * så prototypen og editoren i Slaids griper det samme. Her er bare hva et
 * drag gjør med prototypens tilstand.
 *
 * Statisk modus: punktene og håndtakene er gradientens egne.
 * Animert modus: det animerte rutenettet vises som tynne linjer og prikker
 * (det kan ikke dras), og grunnpunktene vises som ringer som kan dras – da
 * endres grunntilstanden mens animasjonen fortsetter rundt den.
 */

import { memo } from 'react'
import { moveNode, setHandle, type MeshFrame, type Vec2 } from '../../../../src/domain/mesh'
import { MeshOverlay } from '../../../../src/ui/mesh/MeshOverlay'
import { useCurrentDocument, useStore } from './store'

interface Props {
  frame: MeshFrame
  width: number
  height: number
}

export const Overlay = memo(function Overlay({ frame, width, height }: Props) {
  const doc = useCurrentDocument()
  const mode = useStore((s) => s.mode)
  const view = useStore((s) => s.view)
  const selected = useStore((s) => s.selected)
  const select = useStore((s) => s.select)
  const updateMesh = useStore((s) => s.updateMesh)

  return (
    <MeshOverlay
      mesh={doc.mesh}
      frame={frame}
      width={width}
      height={height}
      view={view}
      selected={selected}
      animated={mode === 'animated'}
      onPress={(event, target, toUnit) => {
        if (!target) {
          select(null)
          return
        }
        const svg = event.currentTarget
        const pointerId = event.pointerId
        svg.setPointerCapture(pointerId)
        const start = toUnit(event.clientX, event.clientY)
        // Hvor langt fra pekeren det som gripes, ligger: det følger pekeren med samme avstand.
        let apply: (p: Vec2) => void
        if (target.kind === 'node') {
          select(target.index)
          const node = doc.mesh.nodes[target.index].position
          const offset = { x: node.x - start.x, y: node.y - start.y }
          apply = (p) => updateMesh((m) => moveNode(m, target.index, { x: p.x + offset.x, y: p.y + offset.y }))
        } else {
          const { item } = target.grip
          const index = selected!
          const offset = { x: item.end.x - start.x, y: item.end.y - start.y }
          apply = (p) =>
            updateMesh((m) => {
              const node = m.nodes[index].position
              const end = { x: p.x + offset.x, y: p.y + offset.y }
              return setHandle(m, index, item.axis, { x: (end.x - node.x) * item.sign, y: (end.y - node.y) * item.sign })
            })
        }
        const move = (moved: PointerEvent) => {
          if (moved.pointerId === pointerId) apply(toUnit(moved.clientX, moved.clientY))
        }
        const end = (ended: PointerEvent) => {
          if (ended.pointerId !== pointerId) return
          svg.removeEventListener('pointermove', move)
          svg.removeEventListener('pointerup', end)
          svg.removeEventListener('pointercancel', end)
        }
        svg.addEventListener('pointermove', move)
        svg.addEventListener('pointerup', end)
        svg.addEventListener('pointercancel', end)
      }}
    />
  )
})
