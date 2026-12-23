// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Icon, type IconName } from './Icon'

/** De minste størrelsene prikkikonene tegnes i, i piksler på skjermen. */
const SMALLEST = { more: 15, handle: 13 } satisfies Partial<Record<IconName, number>>

describe('ikoner som bare er prikker', () => {
  it.each(Object.entries(SMALLEST))('%s har fylte prikker på minst to piksler', (name, size) => {
    const markup = renderToStaticMarkup(<Icon name={name as IconName} size={size} />)
    const radii = [...markup.matchAll(/<circle[^>]* r="([\d.]+)"/g)].map((match) => Number(match[1]))
    expect(radii.length).toBeGreaterThanOrEqual(3)
    expect(markup).toContain('fill="currentColor"')
    // viewBox er 24 bred.
    for (const radius of radii) expect((2 * radius * size) / 24).toBeGreaterThanOrEqual(2)
  })
})
