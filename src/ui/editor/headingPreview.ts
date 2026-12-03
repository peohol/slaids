/**
 * Fargen på én bestemt overskrift (§ 14.1), og et utkast av den.
 *
 * Fargevelgeren i verktøylinjen hører til overskriften markøren står i – også
 * når utvalget går over flere – så både utkastet og det som lagres, gjelder
 * den ene, identifisert ved posisjonen.
 *
 * Utkastet er en gradient mens den dras i editoren, vist uten å endre
 * dokumentet: et dekor på overskriften, ikke en endring – ingen angresteg,
 * ingen lagring, og tekstfeltet sender ingenting videre. Dekoret følger
 * overskriften om teksten foran endres, og er borte når utkastet tas bort,
 * eller overskriften er det.
 */

import type { Editor } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { parseFill, type Fill } from '../../domain/fill'
import { cssText, headingFillStyle } from '../slide/pillTokens'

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

/** Overskriften som begynner på `pos`, eller `null` når det ikke er en der. */
function headingAt(editor: Editor, pos: number) {
  const node = editor.state.doc.nodeAt(pos)
  return node?.type.name === 'heading' ? node : null
}

/** Fargen overskriften på `pos` har fått selv, eller `null` når den følger sin standard. */
export function headingFillAt(editor: Editor, pos: number): Fill | null {
  return parseFill(headingAt(editor, pos)?.attrs.color)
}

/**
 * Gi overskriften på `pos` – bare den – fargen `fill` (`null`: standard). Med
 * `focus` får teksten fokus igjen; gradienteditoren har det selv mens den er åpen.
 */
export function setHeadingFillAt(editor: Editor, pos: number, fill: Fill | null, focus: boolean): boolean {
  const node = headingAt(editor, pos)
  if (!node) return false
  const chain = editor.chain()
  return (focus ? chain.focus() : chain)
    .command(({ tr }) => {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, color: fill })
      return true
    })
    .run()
}

/** Vis `fill` på overskriften som begynner på `pos`, eller ta utkastet bort (`null`). */
export function previewHeadingFill(editor: Editor, pos: number, fill: Fill | null): void {
  if (editor.isDestroyed) return
  const preview = fill === null ? null : { pos, style: cssText(headingFillStyle(fill)) }
  editor.view.dispatch(editor.state.tr.setMeta(key, preview).setMeta('addToHistory', false))
}
