// @vitest-environment node
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SlaidsLogo } from './SlaidsLogo'

describe('logoen', () => {
  it('heter Slaids, og er stille når knappen den ligger i allerede har et navn', () => {
    expect(renderToStaticMarkup(<SlaidsLogo height={30} />)).toContain('role="img" aria-label="Slaids"')
    const decorative = renderToStaticMarkup(<SlaidsLogo symbolOnly decorative height={18} />)
    expect(decorative).toContain('aria-hidden="true"')
    expect(decorative).not.toContain('aria-label')
  })

  it('har egen overgang per logo, så to på samme side ikke deler id', () => {
    const markup = renderToStaticMarkup(
      <>
        <SlaidsLogo height={30} />
        <SlaidsLogo symbolOnly height={18} />
      </>,
    )
    const ids = [...markup.matchAll(/<linearGradient id="([^"]+)"/g)].map((match) => match[1])
    expect(new Set(ids).size).toBe(2)
    for (const id of ids) expect(markup).toContain(`fill="url(#${id})"`)
  })
})

/** Bredde og høyde fra hodet i en PNG-fil. */
function pngSize(path: string): string {
  const bytes = readFileSync(path)
  expect(bytes.subarray(1, 4).toString()).toBe('PNG')
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`
}

describe('ikonene i fanen og på hjemskjermen', () => {
  const page = readFileSync('index.html', 'utf8')
  const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as {
    icons: { src: string; sizes: string; purpose?: string }[]
  }

  it('finnes, alle som siden peker på', () => {
    const links = [...page.matchAll(/<link rel="(?:icon|apple-touch-icon|manifest)" href="([^"]+)"/g)]
    expect(links).toHaveLength(4)
    for (const [, href] of links) expect(readFileSync(`public${href}`).length).toBeGreaterThan(0)
  })

  it('har størrelsene telefonene ber om', () => {
    expect(pngSize('public/apple-touch-icon.png')).toBe('180x180')
    expect(manifest.icons.map((icon) => pngSize(`public${icon.src}`))).toEqual(manifest.icons.map((icon) => icon.sizes))
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true)
  })

  it('lar en snarvei beholde sidens egen tittel og adresse', () => {
    // Med navn eller startadresse ville en delt presentasjon åpnet biblioteket.
    for (const field of ['name', 'short_name', 'start_url', 'scope']) expect(manifest).not.toHaveProperty(field)
  })
})
