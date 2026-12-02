/**
 * Et utkast av en overskrifts farge, vist uten å endre dokumentet (§ 14.1): en
 * gradient mens den dras i editoren. Et dekor på overskriften, ikke en
 * endring – ingen angresteg, ingen lagring, og tekstfeltet sender ingenting
 * videre. Dekoret følger overskriften om teksten foran endres, og er borte når
 * utkastet tas bort, eller overskriften er det.
 */

import type { Editor } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { fillCss, fillTextColor, type Fill } from '../../domain/fill'

interface HeadingPreview {
  pos: number
  style: string
}

const key = new PluginKey<HeadingPreview | null>('slaidsHeadingPreview')

export const headingPreviewPlugin = (): Plugin<HeadingPreview | null> =>
  new Plugin<HeadingPreview | null>({
    key,
    state: {
      init: () => null,
      apply(tr, preview) {
        const meta = tr.getMeta(key) as HeadingPreview | null | undefined
        if (meta !== undefined) return meta
        if (!preview || !tr.docChanged) return preview
        const mapped = tr.mapping.mapResult(preview.pos)
        return mapped.deleted ? null : { ...preview, pos: mapped.pos }
      },
    },
    props: {
      decorations(state) {
        const preview = key.getState(state)
        const node = preview ? state.doc.nodeAt(preview.pos) : null
        if (!preview || node?.type.name !== 'heading') return null
        return DecorationSet.create(state.doc, [
          Decoration.node(preview.pos, preview.pos + node.nodeSize, { style: preview.style }),
        ])
      },
    },
  })

/** Vis `fill` på overskriften som begynner på `pos`, eller ta utkastet bort (`null`). */
export function previewHeadingFill(editor: Editor, pos: number, fill: Fill | null): void {
  if (editor.isDestroyed) return
  const preview = fill === null ? null : { pos, style: `background:${fillCss(fill)};color:${fillTextColor(fill)}` }
  editor.view.dispatch(editor.state.tr.setMeta(key, preview).setMeta('addToHistory', false))
}
