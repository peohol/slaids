/**
 * Legger et nøkkelbilde på en slide som allerede er tegnet av appens egen
 * renderer. Ingenting tegnes på nytt og ingen geometri regnes om: sonen,
 * tittelen eller pillen får CSS-variabler, og `keyframes.css` sier hva de
 * gjør med hver del.
 *
 * Variablene settes bare på sonens ytterste boks, aldri inni den. Innholdet
 * der overvåkes av forminskingen (`ZoneFitBox`), som ville målt på nytt for
 * hvert bilde i en bevegelse om noe inni ble endret.
 */

import { SLIDE_HEIGHT, SLIDE_WIDTH, SECTION_PILL_PADDING_X_EM } from '../../../../src/domain/constants'
import { computeSlideGeometry, edgeTitleSide, type GeometryOptions } from '../../../../src/domain/geometry'
import { themeMetrics } from '../../../../src/domain/metrics'
import { titleAlign } from '../../../../src/domain/richdoc'
import type { PresentationTheme, Rect, Slide } from '../../../../src/domain/types'
import { elementsOf, textOf, type ElementTree } from '../model/elements'
import { outerOffset, resolveKeyframe, type Visual, type Visuals } from '../model/geometry'
import type { SnapPoints } from '../model/snap'
import type { Align, ElementDef, Keyframe } from '../model/types'
import { TypedText } from './typing'

/** Et elements tilstand akkurat nå; midt i en overgang ligger justeringen mellom to. */
export interface PaintedVisual extends Visual {
  toward?: { align: Align | null; progress: number }
}

export type PaintedVisuals = ReadonlyMap<string, PaintedVisual>

interface PillShape {
  left: number
  width: number
  paddingLeft: number
  paddingRight: number
  /** Avrundingen i hver ende, 0–1. */
  roundLeft: number
  roundRight: number
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t
/** Hvor nær null en opasitet regnes som skjult. */
const INVISIBLE = 0.001

export class SlidePainter {
  readonly tree: ElementTree
  private readonly root: HTMLElement
  private readonly slide: Slide
  private readonly theme: PresentationTheme
  private readonly texts = new Map<string, TypedText>()
  private readonly rects: ReadonlyMap<string, Rect>
  private readonly baseTitle: Rect | null
  private current: PaintedVisuals = new Map()

  constructor(root: HTMLElement, slide: Slide, theme: PresentationTheme, options: GeometryOptions) {
    this.root = root
    this.slide = slide
    this.theme = theme
    this.tree = elementsOf(slide)
    const geometry = slide.kind === 'content' ? computeSlideGeometry(slide, options) : null
    this.rects = geometry?.rects ?? new Map()
    this.baseTitle = geometry?.titleRect ?? null
  }

  get slideId(): string {
    return this.slide.id
  }

  get visuals(): PaintedVisuals {
    return this.current
  }

  resolve(keyframe: Keyframe | undefined): Visuals {
    return resolveKeyframe(this.tree, keyframe, (id, align) => this.ordinaryFrame(id, align))
  }

  dispose(): void {
    for (const text of this.texts.values()) text.dispose()
    this.texts.clear()
  }

  /* ---------------------------------------------------------------- *
   * Mål
   * ---------------------------------------------------------------- */

  private zone(nodeId: string | undefined): HTMLElement | null {
    return nodeId ? this.root.querySelector<HTMLElement>(`.slide-zone[data-node-id="${CSS.escape(nodeId)}"]`) : null
  }

  /** Boksen variablene til en slidetittel eller en linje på en forside settes på. */
  private titleBox(id: string): HTMLElement | null {
    if (this.slide.kind === 'section') return this.root.querySelector<HTMLElement>(`[data-section-line="${id}"]`)
    return this.root.querySelector<HTMLElement>('.slide-title-zone') ?? this.root.querySelector<HTMLElement>('.slide-title')
  }

  private baseAlign(element: ElementDef): Align {
    if (this.slide.kind !== 'content') return 'center'
    if (element.kind === 'title') return this.slide.title ? titleAlign(this.slide.title) : 'center'
    const text = this.zone(element.nodeId)?.querySelector<HTMLElement>('.card-header .rich-doc > *')
    const align = text?.style.textAlign
    return align === 'left' || align === 'right' ? align : 'center'
  }

  private fitsPill(): boolean {
    return themeMetrics(this.theme).titlePill !== null
  }

  /** Bredden av selve tittelteksten. */
  private titleTextWidth(box: HTMLElement): number {
    const line = box.querySelector<HTMLElement>('.rich-doc > *')
    return line ? lineWidth(line, this.scale()) : 0
  }

  private pillShape(box: HTMLElement, align: Align): PillShape {
    const zone = this.baseTitle!
    const metrics = themeMetrics(this.theme)
    const padding = metrics.titleFontSize * SECTION_PILL_PADDING_X_EM
    const side = edgeTitleSide(metrics.titlePill, align)
    const text = box.querySelector<HTMLElement>('.rich-doc')?.offsetWidth ?? 0
    const outsideLeft = zone.x
    const outsideRight = SLIDE_WIDTH - zone.x - zone.width
    const paddingLeft = side === 'left' ? outsideLeft : padding
    const paddingRight = side === 'right' ? outsideRight : padding
    const width = text + paddingLeft + paddingRight
    const plain = { left: zone.x, center: zone.x + (zone.width - width) / 2, right: zone.x + zone.width - width }[align]
    return {
      left: side === 'left' ? 0 : side === 'right' ? SLIDE_WIDTH - width : plain,
      width,
      paddingLeft,
      paddingRight,
      roundLeft: side === 'left' ? 0 : 1,
      roundRight: side === 'right' ? 0 : 1,
    }
  }

  private scale(): number {
    return this.root.getBoundingClientRect().width / SLIDE_WIDTH || 1
  }

  /** Rammen elementet har når ingenting er forskjøvet, i slidens koordinater. */
  ordinaryFrame(id: string, align: Align | null = null): Rect | null {
    const element = this.tree.get(id)
    if (!element) return null
    if (element.kind === 'title') {
      const box = this.titleBox(id)
      if (!box) return null
      if (this.slide.kind === 'section') {
        return { x: box.offsetLeft, y: box.offsetTop, width: box.offsetWidth, height: box.offsetHeight }
      }
      const zone = this.baseTitle
      if (!zone) return null
      const chosen = align ?? this.baseAlign(element)
      if (!this.fitsPill()) {
        const width = this.titleTextWidth(box)
        const x = { left: zone.x, center: zone.x + (zone.width - width) / 2, right: zone.x + zone.width - width }[chosen]
        return { x, y: zone.y, width, height: zone.height }
      }
      const shape = this.pillShape(box, chosen)
      return { x: shape.left, y: zone.y, width: shape.width, height: zone.height }
    }
    return (element.nodeId && ['group', 'card', 'container', 'image', 'video'].includes(element.kind) && this.rects.get(element.nodeId)) || null
  }

  /**
   * Der elementet står midt i sonen sin. En sone fylles av innholdet, så midten
   * er den ordinære plassen. En slidetittel kan stå til siden i tittelfeltet, og
   * fester seg både der den ellers står og midt i feltet.
   */
  snapPoints(id: string): SnapPoints | null {
    const home = this.ordinaryFrame(id, this.current.get(id)?.align ?? null)
    if (!home) return null
    const zone = this.tree.get(id)?.kind === 'title' && this.baseTitle ? this.baseTitle : home
    const middle = Math.round(zone.x + zone.width / 2 - home.x - home.width / 2)
    return { x: middle === 0 ? [0] : [0, middle], y: [0], zone }
  }

  /** Delen elementet tegnes i, for elementene som ligger inni en sone eller tittel. */
  private part(element: ElementDef): HTMLElement | null {
    switch (element.kind) {
      case 'title-text':
        return this.titleBox(element.parent ?? '')?.querySelector<HTMLElement>('.rich-doc') ?? null
      case 'panel':
        return this.zone(element.nodeId)?.querySelector<HTMLElement>('.card-header') ?? null
      case 'panel-text':
        return this.zone(element.nodeId)?.querySelector<HTMLElement>('.card-header .rich-doc') ?? null
      case 'body':
        return this.zone(element.nodeId)?.querySelector<HTMLElement>('.card-body') ?? null
      case 'field':
        return this.zone(element.nodeId)?.querySelectorAll<HTMLElement>('.subfield')[element.fieldIndex ?? 0] ?? null
      case 'caption':
        return this.zone(element.nodeId)?.querySelector<HTMLElement>('.image-caption') ?? null
      default:
        return null
    }
  }

  /** Rammen slik elementet står nå, i slidens koordinater. Et nedtrukket panel står der det er på vei fra. */
  frame(id: string): Rect | null {
    const element = this.tree.get(id)
    if (!element) return null
    const visual = this.current.get(id)
    const ordinary = this.ordinaryFrame(id, visual?.align ?? null)
    if (ordinary) {
      const outer = outerOffset(this.tree, this.current, id)
      return { ...ordinary, x: ordinary.x + outer.x + (visual?.x ?? 0), y: ordinary.y + outer.y + (visual?.y ?? 0) }
    }
    const part = this.part(element)
    if (!part) return null
    const page = this.root.getBoundingClientRect()
    const box = part.getBoundingClientRect()
    const scale = page.width / SLIDE_WIDTH || 1
    const panel = element.kind === 'panel' ? element : element.kind === 'panel-text' ? this.tree.get(element.parent ?? '') : undefined
    const travel = panel ? (this.current.get(panel.id)?.down ?? 0) * this.panelTravel(panel) : 0
    return { x: (box.left - page.left) / scale, y: (box.top - page.top) / scale - travel, width: box.width / scale, height: box.height / scale }
  }

  /** Hvor langt panelet må ned for å stå helt bak innholdet. */
  private panelTravel(panel: ElementDef): number {
    const header = this.part(panel)
    const body = header?.nextElementSibling
    return header && body instanceof HTMLElement ? body.offsetTop - header.offsetTop : 0
  }

  /* ---------------------------------------------------------------- *
   * Tegning
   * ---------------------------------------------------------------- */

  /**
   * Legg tilstanden på sliden. `resting` er en tilstand som blir stående: da
   * skjules det som ligger helt utenfor sliden, så skyggen ikke stikker inn.
   */
  paint(visuals: PaintedVisuals, resting = true): void {
    this.current = visuals
    for (const element of this.tree.values()) {
      if (element.parent && this.tree.get(element.parent)?.kind !== 'group') continue
      if (element.kind === 'group') continue
      if (element.kind === 'title') this.paintTitle(element, visuals, resting)
      else this.paintZone(element, visuals, resting)
    }
  }

  private opacity(visuals: PaintedVisuals, id: string): number {
    let product = 1
    for (let element = this.tree.get(id); element; element = element.parent ? this.tree.get(element.parent) : undefined) {
      product *= visuals.get(element.id)?.opacity ?? 1
    }
    return product
  }

  private base(box: HTMLElement, element: ElementDef, visuals: PaintedVisuals, resting: boolean): Record<string, string> {
    const own = visuals.get(element.id)
    const outer = outerOffset(this.tree, visuals, element.id)
    const x = outer.x + (own?.x ?? 0)
    const y = outer.y + (own?.y ?? 0)
    const opacity = this.opacity(visuals, element.id)
    const frame = resting && (x !== 0 || y !== 0) ? this.ordinaryFrame(element.id, own?.align ?? null) : null
    const outside =
      frame !== null &&
      (frame.x + x + frame.width <= 0.5 || frame.x + x >= SLIDE_WIDTH - 0.5 || frame.y + y + frame.height <= 0.5 || frame.y + y >= SLIDE_HEIGHT - 0.5)
    box.toggleAttribute('data-kf', true)
    box.toggleAttribute('data-kf-hidden', opacity < INVISIBLE || outside)
    box.toggleAttribute('data-kf-moved', x !== 0 || y !== 0)
    return { '--kf-x': `${x}px`, '--kf-y': `${y}px`, '--kf-o': num(opacity) }
  }

  private paintTitle(element: ElementDef, visuals: PaintedVisuals, resting: boolean): void {
    const box = this.titleBox(element.id)
    if (!box) return
    const variables = this.base(box, element, visuals, resting)
    const text = textOf(element.id)
    variables['--kf-text-o'] = num(visuals.get(text)?.opacity ?? 1)
    const visual = visuals.get(element.id)
    const from = visual?.align ?? null
    const toward = visual?.toward
    const aligned = this.slide.kind === 'content' && (from !== null || (toward !== undefined && toward.align !== null))
    box.toggleAttribute('data-kf-align', aligned)
    if (aligned) {
      const base = this.baseAlign(element)
      const t = toward?.progress ?? 0
      const pair = [from ?? base, toward?.align ?? (toward ? base : (from ?? base))] as const
      if (this.fitsPill()) {
        const [a, b] = pair.map((align) => this.pillShape(box, align))
        const pill = box.querySelector<HTMLElement>('.title-pill')
        const radius = (pill?.offsetHeight ?? 0) / 2
        variables['--kf-pill-left'] = `${mix(a.left, b.left, t) - this.baseTitle!.x}px`
        variables['--kf-pill-pl'] = `${mix(a.paddingLeft, b.paddingLeft, t)}px`
        variables['--kf-pill-pr'] = `${mix(a.paddingRight, b.paddingRight, t)}px`
        variables['--kf-pill-rl'] = `${mix(a.roundLeft, b.roundLeft, t) * radius}px`
        variables['--kf-pill-rr'] = `${mix(a.roundRight, b.roundRight, t) * radius}px`
      } else {
        const place = (align: Align) => this.ordinaryFrame(element.id, align)?.x ?? 0
        variables['--kf-shift'] = `${mix(place(pair[0]), place(pair[1]), t) - place(base)}px`
      }
    }
    set(box, variables)
    this.type(text, visuals)
  }

  private paintZone(element: ElementDef, visuals: PaintedVisuals, resting: boolean): void {
    const box = this.zone(element.nodeId)
    if (!box) return
    const variables = this.base(box, element, visuals, resting)
    const own = (id: string) => visuals.get(id)?.opacity ?? 1
    let fields = element.children
    let panelOpacity = 0
    let bodyOpacity = 1
    let down = 0
    let shift = 0
    for (const id of element.children) {
      const child = this.tree.get(id)
      if (child?.kind === 'body') {
        bodyOpacity = own(id)
        fields = child.children
      } else if (child?.kind === 'panel') {
        const visual = visuals.get(id)
        panelOpacity = own(id)
        down = visual?.down ?? 0
        shift = this.headerShift(child, visual)
        const text = child.children[0]
        variables['--kf-panel-text-o'] = num(own(text))
        // Justeringen bruker høyden også når panelet er oppe, så en gammel verdi må ikke bli stående.
        variables['--kf-panel-y'] = '0px'
        if (down > 0) this.panelVariables(child, down, variables)
        this.type(text, visuals)
      }
    }
    box.toggleAttribute('data-kf-down', down > 0)
    box.toggleAttribute('data-kf-panel-align', shift !== 0)
    variables['--kf-panel-o'] = num(panelOpacity)
    variables['--kf-body-o'] = num(bodyOpacity)
    // Et sammenhengende kort har én skygge for begge delene.
    variables['--kf-card-o'] = num(Math.max(panelOpacity, bodyOpacity))
    variables['--kf-panel-shift'] = `${shift}px`
    fields.forEach((id, index) => {
      const child = this.tree.get(id)
      if (!child) return
      if (child.kind === 'caption') variables['--kf-caption-o'] = num(own(id))
      if (child.kind === 'field') {
        variables[`--kf-f${index}`] = num(own(id))
        if (index > 0) variables[`--kf-d${index}`] = num(Math.min(own(fields[index - 1]), own(id)))
      }
      this.type(id, visuals)
    })
    set(box, variables)
  }

  private panelVariables(panel: ElementDef, down: number, variables: Record<string, string>): void {
    const travel = this.panelTravel(panel)
    const visible = travel * (1 - down)
    variables['--kf-panel-y'] = `${travel * down}px`
    variables['--kf-panel-visible'] = `${visible}px`
    variables['--kf-panel-in'] = num(1 - down)
    variables['--kf-panel-visibility'] = visible <= 0 ? 'hidden' : 'inherit'
    // Innholdets øvre hjørner rundes av først når panelet er lavere enn hjørnet.
    variables['--kf-corner'] = `max(0px, var(--slaids-card-radius) - ${visible}px)`
  }

  /** Hvor langt tittelpanelet, eller teksten i det, flyttes for å stå i en annen justering. */
  private headerShift(panel: ElementDef, visual: PaintedVisual | undefined): number {
    if (!visual || (visual.align === null && !visual.toward?.align)) return 0
    const header = this.part(panel)
    if (!header) return 0
    const base = this.baseAlign(panel)
    const free =
      themeMetrics(this.theme).titledCardStyle === 'joined'
        ? this.headerTextRoom(header)
        : (header.parentElement?.offsetWidth ?? 0) - header.offsetWidth - themeMetrics(this.theme).cardTitleInset
    const place = { left: 0, center: Math.max(0, free) / 2, right: Math.max(0, free) }
    const from = place[visual.align ?? base]
    const to = visual.toward ? place[visual.toward.align ?? base] : from
    return mix(from, to, visual.toward?.progress ?? 0) - place[base]
  }

  private headerTextRoom(header: HTMLElement): number {
    const style = getComputedStyle(header)
    const line = header.querySelector<HTMLElement>('.rich-doc > *')
    const room = header.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    return line ? room - lineWidth(line, this.scale()) : 0
  }

  private type(id: string, visuals: PaintedVisuals): void {
    const written = visuals.get(id)?.written ?? 1
    let text = this.texts.get(id)
    if (text?.stale) {
      text.dispose()
      this.texts.delete(id)
      text = undefined
    }
    if (!text) {
      if (written >= 1) return
      const element = this.tree.get(id)
      const part = element ? this.part(element) : null
      const root = part?.matches('.rich-doc') ? part : (part?.querySelector<HTMLElement>('.rich-doc') ?? null)
      if (!root) return
      text = new TypedText(root)
      this.texts.set(id, text)
    }
    text.show(written)
  }
}

const num = (value: number): string => String(Math.round(value * 1e4) / 1e4)

function set(box: HTMLElement, variables: Record<string, string>): void {
  for (const [name, value] of Object.entries(variables)) {
    if (box.style.getPropertyValue(name) !== value) box.style.setProperty(name, value)
  }
}

/** Bredden av selve teksten i en linje, uansett hvor bred boksen rundt er. */
function lineWidth(line: HTMLElement, scale: number): number {
  const range = document.createRange()
  range.selectNodeContents(line)
  return range.getBoundingClientRect().width / scale
}
