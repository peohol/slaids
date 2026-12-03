/**
 * Hvilke fyll på en slide som verken svart eller hvit tekst kan leses godt på
 * (§ 14.1, «Tekstfarge og kontrast»): grunnlaget for kontrastmerket i
 * editoren. Bare fyll som har tekst på seg telles – bakgrunnen, pillene,
 * kortene, korttitlene og bildetekstene – og hvert med fargen som faktisk
 * tegnes, arvet eller valgt.
 *
 * Bare en gradient, eller en gjennomsiktig kortflate over en bakgrunn med
 * variasjon (§ 14.3), kan komme under kravet; en heldekkende farge får alltid
 * en tekstfarge som når det.
 */

import { WHITE } from './color'
import { hasCardTitle, imagePanelOf } from './content'
import { fillContrast, parseFill, type Fill, type FillContrast } from './fill'
import { collectLeaves } from './layout'
import { sectionGoverning } from './presentation'
import { surfaceContrast } from './surfaceContrast'
import {
  effectiveSurfaceEffects,
  isTranslucent,
  NEUTRAL_CARD_SURFACE_EFFECTS,
  type CardSurfaceEffects,
} from './surfaceEffect'
import type { Presentation, ZoneContent } from './types'

type SectionColors = Pick<ReturnType<typeof sectionGoverning>, 'backgroundColor' | 'accentColor'>

export const FILL_WARNING_LABELS = {
  background: 'Bakgrunnen',
  accent: 'Aksenten',
  card: 'Et kort',
  cardTitle: 'En korttittel',
  heading: 'En overskrift',
  caption: 'En bildetekst',
  translucentCard: 'Et gjennomsiktig kort',
  translucentCardTitle: 'En gjennomsiktig korttittel',
} as const

export type FillWarning = keyof typeof FILL_WARNING_LABELS

/** Den vanlige forklaringen: en gradient ingen tekstfarge kan leses over hele. */
export const CONTRAST_WARNING =
  'Verken svart eller hvit tekst får nok kontrast over hele gradienten. Deler av teksten kan bli vanskelige å lese.'

/** Advarslene som gjelder en gjennomsiktig kortflate, med sin egen forklaring. */
export const TRANSLUCENT_WARNINGS: readonly FillWarning[] = ['translucentCard', 'translucentCardTitle']

/**
 * En gjennomsiktig kortflate (§ 14.3): teksten leses mot fyllet og det som
 * synes gjennom det, så forklaringen sier hva brukeren selv kan endre.
 */
export const TRANSLUCENT_CONTRAST_WARNING =
  'Teksten leses mot det som synes gjennom et gjennomsiktig kort eller en gjennomsiktig korttittel. Bakgrunnen bak varierer så mye at verken svart eller hvit tekst får nok kontrast overalt. Høyere opasitet eller en roligere bakgrunn gjør teksten lettere å lese.'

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

/**
 * Hvor lesbar teksten er på hver flate i ett innhold, med hva flaten er.
 * Kortflatene leses mot det som synes gjennom dem når de er gjennomsiktige
 * (`surfaceContrast`); det hvite innholdet i et kort med tittel telles bare da.
 */
function contentContrasts(
  content: ZoneContent,
  section: SectionColors,
  theme: CardSurfaceEffects,
): [FillWarning, FillContrast][] {
  const out: [FillWarning, FillContrast][] = []
  const effects = effectiveSurfaceEffects(theme, content)
  const card = isTranslucent(effects.card) ? 'translucentCard' : 'card'
  if (content.kind === 'untitled-card') {
    out.push([card, surfaceContrast(content.backgroundColor, effects.card, section.backgroundColor)])
  }
  if (content.kind === 'titled-card' && card === 'translucentCard') {
    out.push([card, surfaceContrast(WHITE, effects.card, section.backgroundColor)])
  }
  const pill = hasCardTitle(content) ? (content.headerColor ?? section.accentColor) : section.accentColor
  if (hasCardTitle(content)) {
    const title = isTranslucent(effects.cardTitle) ? 'translucentCardTitle' : 'cardTitle'
    out.push([title, surfaceContrast(pill, effects.cardTitle, section.backgroundColor)])
  }
  const headings: Fill[] = []
  headingFills(content, pill, headings)
  for (const fill of headings) out.push(['heading', fillContrast(fill)])
  // En bildetekst uten egen farge har tonen til pillen den hører til.
  const caption = imagePanelOf(content)?.caption
  if (caption) out.push(['caption', fillContrast(caption.color ?? pill)])
  return out
}

/** Hva på sliden som har for lav kontrast, hver ting én gang, i en fast rekkefølge. */
export function fillWarnings(presentation: Presentation, slideId: string): FillWarning[] {
  const slide = presentation.slides.find((entry) => entry.id === slideId)
  // En miniapp eller video fyller hele sliden selv: ingen Slaids-tekst står mot bakgrunnen.
  if (!slide || (slide.kind !== 'content' && slide.kind !== 'section')) return []
  const section = sectionGoverning(presentation, slideId)
  const contrasts: [FillWarning, FillContrast][] = [['background', fillContrast(section.backgroundColor)]]
  // Aksenten bærer tekst på en inndelingsside, og på en slide med tittelpille.
  const pillTitle = slide.kind === 'content' && slide.title !== null && presentation.theme.slideTitleStyle === 'pill'
  if (slide.kind === 'section' || pillTitle) contrasts.push(['accent', fillContrast(section.accentColor)])
  if (slide.kind === 'content') {
    const theme = presentation.theme.cardEffects ?? NEUTRAL_CARD_SURFACE_EFFECTS
    for (const leaf of collectLeaves(slide.root)) {
      if (leaf.content) contrasts.push(...contentContrasts(leaf.content, section, theme))
    }
  }
  const found = new Set(contrasts.filter(([, contrast]) => !contrast.sufficient).map(([what]) => what))
  return (Object.keys(FILL_WARNING_LABELS) as FillWarning[]).filter((what) => found.has(what))
}

/**
 * Forklaringene til et sett advarsler, hver én gang og i fast rekkefølge: den
 * samme teksten kontrastmerket i editoren viser og agentenes validering gir.
 */
export function fillWarningExplanations(warnings: readonly FillWarning[]): string[] {
  const out: string[] = []
  if (warnings.some((what) => what !== 'caption' && !TRANSLUCENT_WARNINGS.includes(what))) out.push(CONTRAST_WARNING)
  if (warnings.some((what) => TRANSLUCENT_WARNINGS.includes(what))) out.push(TRANSLUCENT_CONTRAST_WARNING)
  if (warnings.includes('caption')) out.push(CAPTION_CONTRAST_WARNING)
  return out
}
