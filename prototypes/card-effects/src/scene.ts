/**
 * Hva prøvesiden tegner: innstillingene (lest fra og skrevet til adressen, så
 * en måling eller et skjermbilde kan gjentas nøyaktig) og sliden de gir.
 *
 * Sliden bygges med Slaids' egne fabrikker og tegnes av den ekte
 * slidetegneren; ingenting her etterligner hvordan et kort ser ut.
 */

import { createCardBody, createTitledCard, createTitledImageCard, createUntitledCard } from '../../../src/domain/content'
import { createLeaf, createSplit } from '../../../src/domain/layout'
import { createSlide } from '../../../src/domain/presentation'
import { paragraphDoc, titleDoc } from '../../../src/domain/richdoc'
import type { CardSurfaceEffects } from '../../../src/domain/surfaceEffect'
import { TITLED_CARD_STYLES, type TitledCardStyle } from '../../../src/domain/constants'
import type { Axis, ContentSlide, LayoutNode, TextAlign, TitleDoc, ZoneContent } from '../../../src/domain/types'

export const BACKGROUNDS = ['pattern', 'mesh', 'mesh-animated', 'color'] as const
export type BackgroundKind = (typeof BACKGROUNDS)[number]

export const LAYOUTS = ['grid', 'chain'] as const
export type LayoutKind = (typeof LAYOUTS)[number]

export const KINDS = ['mixed', 'titled', 'untitled', 'image'] as const
export type KindMix = (typeof KINDS)[number]

export const CARD_STYLES = TITLED_CARD_STYLES

/** Korttitlenes justering; `mixed` veksler venstre, midt, høyre. */
export const ALIGNS = ['center', 'left', 'right', 'mixed'] as const
export type AlignMix = (typeof ALIGNS)[number]

export interface LabSettings {
  background: BackgroundKind
  style: TitledCardStyle
  cards: number
  layout: LayoutKind
  kinds: KindMix
  align: AlignMix
  /** Lange korttitler, så en fane går helt ut mot kortets hjørner. */
  wideTitles: boolean
  /** Lang tekst i noen kort uten tittel, så sonen tegnes forminsket. */
  long: boolean
  /** Animert mesh også som fyll i kortene uten tittel (kopier av ett bilde per bilde). */
  animatedCards: boolean
  effects: CardSurfaceEffects
  /** Slidens skala på skjermen; 0 = tilpasset vinduet. */
  scale: number
  /** Skjul kontrollpanelet (målinger og skjermbilder). */
  bare: boolean
}

export const DEFAULT_SETTINGS: LabSettings = {
  background: 'mesh',
  style: 'joined',
  cards: 4,
  layout: 'grid',
  kinds: 'mixed',
  align: 'center',
  wideTitles: false,
  long: false,
  animatedCards: false,
  effects: { card: { opacity: 0.55, blur: 16, brightness: 1 }, cardTitle: { opacity: 0.7, blur: 16, brightness: 1 } },
  scale: 0,
  bare: false,
}

function oneOf<T extends string>(value: string | null, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback
}

function number(value: string | null, fallback: number, min: number, max: number): number {
  const parsed = value === null ? NaN : Number(value)
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback
}

const flag = (value: string | null, fallback: boolean) => (value === null ? fallback : value === '1')

/** Innstillingene i en adresse; det som mangler eller er ugyldig, får standardverdien. */
export function readSettings(search: string): LabSettings {
  const q = new URLSearchParams(search)
  const d = DEFAULT_SETTINGS
  return {
    background: oneOf(q.get('bg'), BACKGROUNDS, d.background),
    style: oneOf(q.get('style'), CARD_STYLES, d.style),
    cards: Math.round(number(q.get('cards'), d.cards, 1, 64)),
    layout: oneOf(q.get('layout'), LAYOUTS, d.layout),
    kinds: oneOf(q.get('kinds'), KINDS, d.kinds),
    align: oneOf(q.get('align'), ALIGNS, d.align),
    wideTitles: flag(q.get('wide'), d.wideTitles),
    long: flag(q.get('long'), d.long),
    animatedCards: flag(q.get('acards'), d.animatedCards),
    effects: {
      card: {
        opacity: number(q.get('o'), d.effects.card.opacity, 0, 1),
        blur: number(q.get('b'), d.effects.card.blur, 0, 200),
        brightness: number(q.get('l'), d.effects.card.brightness, 0, 3),
      },
      cardTitle: {
        opacity: number(q.get('to'), d.effects.cardTitle.opacity, 0, 1),
        blur: number(q.get('tb'), d.effects.cardTitle.blur, 0, 200),
        brightness: number(q.get('tl'), d.effects.cardTitle.brightness, 0, 3),
      },
    },
    scale: number(q.get('scale'), d.scale, 0, 4),
    bare: flag(q.get('bare'), d.bare),
  }
}

/** Adressens søkedel for innstillingene. */
export function writeSettings(s: LabSettings): string {
  const q = new URLSearchParams({
    bg: s.background,
    style: s.style,
    cards: String(s.cards),
    layout: s.layout,
    kinds: s.kinds,
    align: s.align,
    o: String(s.effects.card.opacity),
    b: String(s.effects.card.blur),
    to: String(s.effects.cardTitle.opacity),
    tb: String(s.effects.cardTitle.blur),
  })
  if (s.wideTitles) q.set('wide', '1')
  if (s.long) q.set('long', '1')
  if (s.animatedCards) q.set('acards', '1')
  if (s.scale) q.set('scale', String(s.scale))
  if (s.bare) q.set('bare', '1')
  return `?${q}`
}

/** Bildet titlede bildekort viser (lages av prøvesiden selv). */
export const LAB_IMAGE_ASSET = 'lab-image'

/** Fargene kortene uten tittel får, etter tur: lyst, mørkt og mettet. */
const CARD_COLORS = ['#FFFFFF', '#1E3A5F', '#F4C95D', '#E4572E']

const LONG_TEXT =
  'Denne teksten er med vilje for lang for kortet, så sonen tegnes forminsket. ' +
  'Uskarpheten bak kortet skal likevel være like sterk som hos naboene, fordi den ' +
  'regnes i slidens koordinater og ikke i den forminskede boksens. '.repeat(3)

const ALIGN_CYCLE: TextAlign[] = ['left', 'center', 'right']

function title(text: string, index: number, settings: LabSettings): TitleDoc {
  const doc = titleDoc(settings.wideTitles ? `${text} – en lang tittel som fyller hele fanen ut mot hjørnene` : text)
  const textAlign = settings.align === 'mixed' ? ALIGN_CYCLE[index % 3] : settings.align
  const [first] = doc.content ?? []
  if (first) first.attrs = { ...first.attrs, textAlign }
  return doc
}

function contentFor(index: number, settings: LabSettings): ZoneContent {
  const order =
    settings.kinds === 'mixed' ? (['titled', 'untitled', 'image'] as const)[index % 3] : settings.kinds
  const n = index + 1
  if (order === 'titled') {
    const card = createTitledCard()
    card.title = title(`Kort ${n}`, index, settings)
    card.body = createCardBody(1)
    card.body.subfields[0].doc = paragraphDoc('Tekst og innhold skal være skarpt og heldekkende.')
    return card
  }
  if (order === 'image') {
    const card = createTitledImageCard(LAB_IMAGE_ASSET)
    card.title = title(`Bilde ${n}`, index, settings)
    return card
  }
  const card = createUntitledCard(CARD_COLORS[index % CARD_COLORS.length])
  const long = settings.long && index % 2 === 1
  card.body.subfields[0].doc = paragraphDoc(long ? LONG_TEXT : `Kort ${n} uten tittel. Skarp tekst.`)
  return card
}

/** `count` blader i et balansert tre med vekslende akser. */
function grid(leaves: LayoutNode[], axis: Axis): LayoutNode {
  if (leaves.length === 1) return leaves[0]
  const half = Math.ceil(leaves.length / 2)
  const next: Axis = axis === 'x' ? 'y' : 'x'
  const parts = [leaves.slice(0, half), leaves.slice(half)]
  return createSplit(axis, parts.map((part) => part.length), parts.map((part) => grid(part, next)))
}

/** En kjede der hvert nivå har ett blad og resten et nivå dypere: dybde `count − 1`. */
function chain(leaves: LayoutNode[], axis: Axis): LayoutNode {
  if (leaves.length === 1) return leaves[0]
  const next: Axis = axis === 'x' ? 'y' : 'x'
  return createSplit(axis, [1, Math.min(2, leaves.length - 1)], [leaves[0], chain(leaves.slice(1), next)])
}

/** Sliden prøvesiden tegner. */
export function buildSlide(settings: LabSettings): ContentSlide {
  const leaves = Array.from({ length: settings.cards }, (_, i) => createLeaf(contentFor(i, settings)))
  const root = settings.layout === 'chain' ? chain(leaves, 'x') : grid(leaves, 'x')
  return createSlide({ hasTitle: true, title: 'Gjennomsiktige og uskarpe kort', root })
}
