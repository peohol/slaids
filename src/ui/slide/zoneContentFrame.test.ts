/**
 * Vertical alignment, as CSS.
 *
 * One stored value drives how a field of flowing text sits inside the room it
 * was given, and the mapping is worth pinning down on its own — a picture has
 * no flow to align and answers the question with a crop instead.
 */

import { boxShadowCss, DEFAULT_BOX_SHADOW } from '../../domain/boxShadow'
import { describe, expect, it } from 'vitest'
import { CARD_RADIUS, DEFAULT_VERTICAL_ALIGN } from '../../domain/constants'
import { themeMetrics } from '../../domain/metrics'
import { flowAlign, titledCardStyles } from './ZoneContentFrame'

describe('flowAlign', () => {
  it('reads an absent alignment as the default', () => {
    expect(flowAlign(undefined)).toBe(flowAlign(DEFAULT_VERTICAL_ALIGN))
    expect(flowAlign('top')).toBe('start')
  })

  it('keeps overflow measurable by aligning safely', () => {
    // Content taller than its field overflows downwards, never up through the
    // top edge: `scrollHeight` only sees what grows past the bottom, and the
    // fit guard reads `scrollHeight`. Plain `center` would hide half of an
    // overflow from the very check meant to catch it.
    for (const align of ['middle', 'bottom'] as const) {
      expect(flowAlign(align).startsWith('safe ')).toBe(true)
    }
    expect(flowAlign('middle')).toBe('safe center')
    expect(flowAlign('bottom')).toBe('safe end')
  })
})

describe('titledCardStyles', () => {
  const look = (style: 'joined' | 'tab' | 'floating', align: 'left' | 'center' | 'right' = 'center') =>
    titledCardStyles(themeMetrics({ titledCardStyle: style }), boxShadowCss(DEFAULT_BOX_SHADOW), align, false)

  it('tegner ett kort med header over hele bredden når tittelen er i ett med innholdet', () => {
    const joined = look('joined')
    expect(joined.card.boxShadow).toBe(boxShadowCss(DEFAULT_BOX_SHADOW))
    expect(joined.header.alignSelf).toBeUndefined()
    expect(joined.bodyIsCard).toBe(false)
  })

  it('gjør ellers innholdet til et eget kort, og hver boks kaster sin egen skygge', () => {
    for (const style of ['tab', 'floating'] as const) {
      const split = look(style)
      expect(split.card.boxShadow, style).toBeUndefined()
      expect(split.card.overflow, style).toBe('visible')
      expect([split.header.boxShadow, split.body.boxShadow], style).toEqual([boxShadowCss(DEFAULT_BOX_SHADOW), boxShadowCss(DEFAULT_BOX_SHADOW)])
      expect(split.body.borderRadius, style).toBe(CARD_RADIUS)
      expect(split.header.width, style).toBe('max-content')
      expect(split.bodyIsCard, style).toBe(true)
    }
  })

  it('lar en fane gå én radius ned bak innholdet', () => {
    const tab = look('tab')
    expect(tab.header.marginBottom).toBe(-CARD_RADIUS)
    expect(tab.body.zIndex).toBe(1)
  })

  it('holder en fane én hjørneradius fra hver kortkant, og aldri bredere enn innholdet minus to, i alle justeringer', () => {
    for (const align of ['left', 'center', 'right'] as const) {
      const { header } = look('tab', align)
      // Fanens kant står der innholdets hjørnebue møter den rette overkanten.
      expect(header.marginInline, align).toBe(CARD_RADIUS)
      expect(header.maxWidth, align).toBe(`calc(100% - ${2 * CARD_RADIUS}px)`)
      // Også en tom tittel holder seg innenfor de samme grensene.
      expect(header.minWidth, align).toContain(`calc(100% - ${2 * CARD_RADIUS}px)`)
    }
  })

  it('holder en svevende header ett globalt gap over innholdet, og lar den bli like bred', () => {
    const tokens = themeMetrics({ titledCardStyle: 'floating' })
    const floating = look('floating')
    expect(floating.header.marginBottom).toBe(tokens.gap)
    expect(floating.header.maxWidth).toBe('calc(100% - 0px)')
  })

  it('plasserer tittelboksen der tittelen er justert', () => {
    expect(look('tab', 'left').header.alignSelf).toBe('flex-start')
    expect(look('tab', 'center').header.alignSelf).toBe('center')
    expect(look('floating', 'right').header.alignSelf).toBe('flex-end')
  })
})
