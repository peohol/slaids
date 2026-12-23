/**
 * Static renderer for stored rich-text documents.
 *
 * The same component renders presentation mode, thumbnails and the offscreen
 * fit measurement, so what is measured is exactly what is shown. It walks the
 * stored ProseMirror JSON directly — no HTML is ever injected.
 */

import { Fragment, type ReactNode } from 'react'
import { citationLabel } from '../../domain/references'
import { parseFill } from '../../domain/fill'
import { headingFillStyle } from './pillTokens'
import { hasFilterPills, hasPill, useAccentSurface } from './accentSurface'
import { OPEN_CLASS, PILL_DOC_CLASS } from './elementPose'
import { alignableBlockOf, drawnAlign, inlineImageOf, type DocField } from '../../domain/richdoc'
import type { RichDoc, RichMark, RichNode } from '../../domain/types'
import type { ElementId } from '../../domain/keyframes/types'
import { useSlideRender } from './SlideRenderContext'
import { usePoseContext } from './usePoseDrawing'
import { InlineAssetImage } from './AssetImage'

function applyMarks(node: RichNode, children: ReactNode): ReactNode {
  const marks: RichMark[] = node.marks ?? []
  return marks.reduce<ReactNode>((content, mark) => {
    switch (mark.type) {
      case 'bold':
        return <strong>{content}</strong>
      case 'italic':
        return <em>{content}</em>
      case 'underline':
        return <u>{content}</u>
      case 'strike':
        return <s>{content}</s>
      case 'subscript':
        return <sub>{content}</sub>
      case 'superscript':
        return <sup>{content}</sup>
      case 'code':
        return <code className="rd-code">{content}</code>
      case 'link': {
        const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : undefined
        return (
          <a className="rd-link" href={href} target="_blank" rel="noreferrer noopener">
            {content}
          </a>
        )
      }
      default:
        return content
    }
  }, children)
}

function Citation({ node }: { node: RichNode }) {
  const { numbering, authorYearLabels, onCitationClick } = useSlideRender()
  const ids = Array.isArray(node.attrs?.referenceIds)
    ? (node.attrs.referenceIds as unknown[]).filter((id): id is string => typeof id === 'string')
    : []
  const label = citationLabel(ids, numbering, authorYearLabels)
  if (!label) return null
  const isRange = !authorYearLabels && label.length > 2
  const classes = [isRange ? 'rd-citation rd-citation--pill' : 'rd-citation']
  if (authorYearLabels) classes.push('rd-citation--author-year')
  if (onCitationClick) classes.push('rd-citation--clickable')
  return (
    <sup
      className={classes.join(' ')}
      title={onCitationClick ? 'Åpne referansen' : undefined}
      onClick={
        onCitationClick
          ? (event) => {
              event.stopPropagation()
              onCitationClick(ids)
            }
          : undefined
      }
    >
      {label}
    </sup>
  )
}

function SlaidsImage({ node }: { node: RichNode }) {
  // `inlineImageOf` is the one reading of the stored node, so this renderer,
  // the fit estimator and the agent's text format cannot disagree about what a
  // picture is. A node with no file behind it is not drawn at all.
  const image = inlineImageOf(node)
  if (!image) return null
  return (
    <div
      className="rd-image-wrapper"
      style={
        {
          width: `${image.widthPercent}%`,
          '--slaids-image-aspect': image.aspect === null ? undefined : String(image.aspect),
          textAlign: drawnAlign(image.align, 'image'),
        } as React.CSSProperties
      }
    >
      <InlineAssetImage assetId={image.assetId} alt={image.alt} />
    </div>
  )
}

/**
 * The alignment a block is drawn with, as the same inline style Tiptap writes.
 *
 * Identical markup from both renderers is what lets one stylesheet position a
 * heading pill (which is `max-content` wide and needs margins, not text-align)
 * without knowing which renderer drew it — so a block that stores nothing is
 * written out with the default here too, never left bare. `drawnAlign` is the
 * one place absent becomes a value.
 */
function alignStyle(node: RichNode, field: DocField): React.CSSProperties {
  return { textAlign: drawnAlign(node.attrs?.textAlign, alignableBlockOf(node.type, field)) }
}

/**
 * `layered` gjelder en tekst som tones lag for lag (`PILL_DOC_CLASS`): pillene
 * i den får teksten i sitt eget lag, og et sitat eller en tabell med piller er
 * åpen (`OPEN_CLASS`).
 */
function renderNodes(nodes: RichNode[] | undefined, field: DocField, layered = false): ReactNode {
  if (!nodes) return null
  return nodes.map((node, index) => <RichNodeView key={index} node={node} field={field} layered={layered} />)
}

function RichNodeView({ node, field, layered }: { node: RichNode; field: DocField; layered: boolean }): ReactNode {
  /** Klassen til et sitat eller en del av en tabell, og innholdet. En åpen tabell er åpen i alle celler. */
  const open = layered && (node.type.startsWith('table') ? node.type !== 'table' || hasPill(node) : hasPill(node))
  const className = (name: string) => (open ? `${name} ${OPEN_CLASS}` : name)
  switch (node.type) {
    case 'text':
      return <Fragment>{applyMarks(node, node.text ?? '')}</Fragment>
    case 'hardBreak':
      return <br />
    case 'paragraph':
      return (
        <p className="rd-p" style={alignStyle(node, field)}>
          {renderNodes(node.content, field) ?? <br />}
        </p>
      )
    /*
     * A heading stores a colour only when somebody picked one. With none, the
     * element carries no colour at all and the deck's default arrives through
     * `--slaids-heading-pill` — so changing it on the cover repaints every such
     * heading without rewriting a single document, and a heading that *was*
     * given a colour keeps it.
     */
    case 'heading':
      return <HeadingView node={node} field={field} layered={layered} />
    case 'bulletList':
      return <ul className="rd-ul">{renderNodes(node.content, field)}</ul>
    case 'orderedList':
      return <ol className="rd-ol">{renderNodes(node.content, field)}</ol>
    case 'listItem':
      return <li className="rd-li">{renderNodes(node.content, field)}</li>
    case 'blockquote':
      return <blockquote className={className('rd-quote')}>{renderNodes(node.content, field, open)}</blockquote>
    case 'codeBlock':
      return (
        <pre className="rd-pre">
          <code>{renderNodes(node.content, field)}</code>
        </pre>
      )
    case 'horizontalRule':
      return <hr className="rd-hr" />
    case 'citation':
      return <Citation node={node} />
    case 'slaidsImage':
      return <SlaidsImage node={node} />
    case 'table':
      return (
        <table className={className('rd-table')}>
          <tbody className={open ? OPEN_CLASS : undefined}>{renderNodes(node.content, field, open)}</tbody>
        </table>
      )
    case 'tableRow':
      return <tr className={open ? OPEN_CLASS : undefined}>{renderNodes(node.content, field, open)}</tr>
    case 'tableHeader':
      return <th className={className('rd-th')}>{renderNodes(node.content, field, open)}</th>
    case 'tableCell':
      return <td className={className('rd-td')}>{renderNodes(node.content, field, open)}</td>
    default:
      return <Fragment>{renderNodes(node.content, field)}</Fragment>
  }
}

/**
 * `field` says which defaults an unaligned block is drawn with: a body field's,
 * or a title's — the one line of a slide title, a card title, a caption or a
 * section, which is centred where running text is not.
 */
/**
 * En overskrift. Med egen farge velges teksten mot pillen der den står – over
 * kortet rundt når aksentformateringen er gjennomsiktig (§ 14.4). `layered`
 * gir teksten sitt eget lag, like stort som pillen, så den kan tones og
 * beskjæres sammen med lagene bak seg (`PILL_DOC_CLASS`).
 */
function HeadingView({ node, field, layered }: { node: RichNode; field: DocField; layered: boolean }) {
  const surface = useAccentSurface()
  const text = renderNodes(node.content, field)
  const color = parseFill(node.attrs?.color)
  return (
    <h1
      className="rd-heading"
      style={{
        ...(color ? headingFillStyle(color, surface) : null),
        ...alignStyle(node, field),
      }}
    >
      {layered ? <span className="rd-heading__text">{text}</span> : text}
    </h1>
  )
}

export function RichDocView({
  doc,
  className,
  field = 'body',
  elementId,
}: {
  doc: RichDoc
  className?: string
  field?: DocField
  /** Teksten som et eget element i et nøkkelbilde (§ 24.2 B). Uten virkning ellers. */
  elementId?: ElementId
}) {
  const drawing = usePoseContext()
  const { theme } = useSlideRender()
  const pills = drawing !== null && hasFilterPills(theme, doc)
  const classes = ['rich-doc', className, pills && PILL_DOC_CLASS].filter(Boolean).join(' ')
  return (
    <div className={classes} {...(elementId && drawing?.part(elementId))}>
      {renderNodes(doc.content, field, pills)}
    </div>
  )
}
