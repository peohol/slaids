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
import { stableJson } from '../../domain/meshFill'
import { accentSurfaceMode, type AccentSurface } from '../slide/accentSurface'
import { cssText, headingFillStyle, headingTextStyle } from '../slide/pillTokens'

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

/**
 * Teksten på overskrifter med egen farge når aksentformateringen er
 * gjennomsiktig (§ 14.4).
 *
 * Tiptap skriver overskriftens stil fra dokumentet alene (`SlaidsHeading`),
 * med teksten valgt mot fargen som om pillen var heldekkende. Over en
 * gjennomsiktig pille må teksten velges mot det som synes gjennom: kortet rundt
 * og sliden. Det vet bare feltet som står i kortet, så det gir pluginen flaten
 * (`setAccentSurface`), og pluginen legger tekststilen – den samme som den
 * statiske visningen skriver (`headingTextStyle`) – på hver slik overskrift som
 * et dekor. Med en heldekkende pille er det ingenting å legge til.
 */
const accentKey = new PluginKey<AccentSurface | null>('slaidsAccentSurface')

export const accentSurfacePlugin = (): Plugin<AccentSurface | null> =>
  new Plugin<AccentSurface | null>({
    key: accentKey,
    state: {
      init: () => null,
      apply(tr, surface) {
        const meta = tr.getMeta(accentKey) as AccentSurface | null | undefined
        return meta === undefined ? surface : meta
      },
    },
    props: {
      decorations(state) {
        const surface = accentKey.getState(state)
        if (!surface) return null
        const previewed = key.getState(state)?.pos
        const decorations: Decoration[] = []
        state.doc.descendants((node, pos) => {
          if (node.type.name !== 'heading') return
          const fill = parseFill(node.attrs.color)
          if (fill && pos !== previewed) {
            decorations.push(Decoration.node(pos, pos + node.nodeSize, { style: cssText(headingTextStyle(fill, surface)) }))
          }
          return false
        })
        return decorations.length > 0 ? DecorationSet.create(state.doc, decorations) : null
      },
    },
  })

/**
 * Gi feltet flaten aksentpillene tegnes over. Bare en endring sendes: samme
 * flate på nytt er ingen transaksjon.
 */
export function setAccentSurface(editor: Editor, surface: AccentSurface): void {
  if (editor.isDestroyed) return
  const next = accentSurfaceMode(surface.effect) ? surface : null
  const current = accentKey.getState(editor.state) ?? null
  if (stableJson(current) === stableJson(next)) return
  editor.view.dispatch(editor.state.tr.setMeta(accentKey, next).setMeta('addToHistory', false))
}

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
  const surface = accentKey.getState(editor.state) ?? undefined
  const preview = fill === null ? null : { pos, style: cssText(headingFillStyle(fill, surface)) }
  editor.view.dispatch(editor.state.tr.setMeta(key, preview).setMeta('addToHistory', false))
}
