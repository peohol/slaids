/**
 * Hvilke fyll på en slide som verken svart eller hvit tekst kan leses godt på
 * (§ 14.1, «Tekstfarge og kontrast»): grunnlaget for kontrastmerket i
 * editoren. Bare fyll som har tekst på seg telles – bakgrunnen, pillene,
 * kortene, korttitlene og bildetekstene – og hvert med fargen som faktisk
 * tegnes, arvet eller valgt.
 *
 * Bare en gradient kan komme under kravet; en heldekkende farge får alltid en
 * tekstfarge som når det.
 */

import { hasCardTitle, imagePanelOf } from './content'
import { fillContrast, parseFill, type Fill } from './fill'
import { collectLeaves } from './layout'
import { sectionGoverning } from './presentation'
import type { Presentation, ZoneContent } from './types'

export const FILL_WARNING_LABELS = {
  background: 'Bakgrunnen',
  accent: 'Aksenten',
  card: 'Et kort',
  cardTitle: 'En korttittel',
  heading: 'En overskrift',
  caption: 'En bildetekst',
} as const

export type FillWarning = keyof typeof FILL_WARNING_LABELS

/**
 * Bildeteksten er et eget tilfelle: teksten er alltid hvit med skygge, over
 * bildet, bak en halvgjennomsiktig utgave av fyllet – så det er ikke en flate
 * tekstfargen velges mot. Den samme regelen avgjør (en gradient ingen
 * tekstfarge kan leses over hele), men forklaringen sier hva det betyr her.
 */
export const CAPTION_CONTRAST_WARNING =
  'Bildeteksten er hvit over bildet, bak en halvgjennomsiktig utgave av gradienten. Gradienten går fra så lyst til så mørkt at ingen tekstfarge kan leses over hele den, og der den er lys, kan den hvite teksten bli vanskelig å lese – særlig over et lyst bilde.'

/** Fyllene i et innhold sine overskriftspiller har, hver sin eller den arvede. */
function headingFills(value: unknown, inherited: Fill, out: Fill[]): void {
  if (Array.isArray(value)) {
    for (const entry of value) headingFills(entry, inherited, out)
    return
  }
  if (typeof value !== 'object' || value === null) return
  const node = value as { type?: unknown; attrs?: { color?: unknown } }
  if (node.type === 'heading') out.push(parseFill(node.attrs?.color) ?? inherited)
  for (const entry of Object.values(value)) headingFills(entry, inherited, out)
}

/** Fyllene i ett innhold, med hva de er. */
function contentFills(content: ZoneContent, accent: Fill): [FillWarning, Fill][] {
  const out: [FillWarning, Fill][] = []
  if (content.kind === 'untitled-card') out.push(['card', content.backgroundColor])
  const pill = hasCardTitle(content) ? (content.headerColor ?? accent) : accent
  if (hasCardTitle(content)) out.push(['cardTitle', pill])
  const headings: Fill[] = []
  headingFills(content, pill, headings)
  for (const fill of headings) out.push(['heading', fill])
  // En bildetekst uten egen farge har tonen til pillen den hører til.
  const caption = imagePanelOf(content)?.caption
  if (caption) out.push(['caption', caption.color ?? pill])
  return out
}

/** Hva på sliden som har for lav kontrast, hver ting én gang, i en fast rekkefølge. */
export function fillWarnings(presentation: Presentation, slideId: string): FillWarning[] {
  const slide = presentation.slides.find((entry) => entry.id === slideId)
  if (!slide) return []
  const section = sectionGoverning(presentation, slideId)
  const fills: [FillWarning, Fill][] = [['background', section.backgroundColor]]
  if (slide.kind === 'section') fills.push(['accent', section.accentColor])
  if (slide.kind === 'content') {
    for (const leaf of collectLeaves(slide.root)) {
      if (leaf.content) fills.push(...contentFills(leaf.content, section.accentColor))
    }
  }
  const found = new Set(fills.filter(([, fill]) => !fillContrast(fill).sufficient).map(([what]) => what))
  return (Object.keys(FILL_WARNING_LABELS) as FillWarning[]).filter((what) => found.has(what))
}
