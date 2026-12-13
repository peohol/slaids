import { describe, expect, it } from 'vitest'
import type { HtmlTagDescriptor, IndexHtmlTransformContext } from 'vite'
import { APP_VERSION_FILE, APP_VERSION_META, parseAppVersionFile } from '../src/state/appVersionFile'
import { appVersionOf, appVersionPlugin } from './appVersionPlugin'

const BUILD = ['assets/index-AAAA.js', 'assets/index-BBBB.css', 'assets/imageWorker-CCCC.js']

describe('appVersionOf', () => {
  it('er den samme for de samme filene, uansett rekkefølge', () => {
    expect(appVersionOf(BUILD)).toBe(appVersionOf([...BUILD].reverse()))
  })

  it('endres når én fil endrer navn, også en som bare lastes ved behov', () => {
    const versions = new Set([
      appVersionOf(BUILD),
      appVersionOf(BUILD.map((name) => name.replace('CCCC', 'DDDD'))),
      appVersionOf(BUILD.map((name) => name.replace('BBBB', 'EEEE'))),
      appVersionOf([...BUILD, 'assets/registry-FFFF.js']),
    ])
    expect(versions.size).toBe(4)
  })

  it('ser bort fra HTML-sidene og versjonsfilen, som ikke har innholdsnavn', () => {
    expect(appVersionOf([...BUILD, 'index.html', 'video-player.html', APP_VERSION_FILE])).toBe(appVersionOf(BUILD))
  })
})

describe('appVersionPlugin', () => {
  it('skriver samme versjon i HTML-siden og i versjonsfilen', () => {
    const plugin = appVersionPlugin()
    const bundle = Object.fromEntries(BUILD.map((name) => [name, {}]))
    const transform = plugin.transformIndexHtml as {
      handler: (html: string, context: IndexHtmlTransformContext) => HtmlTagDescriptor[]
    }
    const [tag] = transform.handler('<html></html>', { bundle } as unknown as IndexHtmlTransformContext)
    expect(tag).toMatchObject({ tag: 'meta', attrs: { name: APP_VERSION_META } })

    const emitted: { fileName: string; source: string }[] = []
    const generateBundle = plugin.generateBundle as (this: unknown, options: unknown, bundle: unknown) => void
    generateBundle.call({ emitFile: (file: { fileName: string; source: string }) => emitted.push(file) }, {}, bundle)
    expect(emitted).toHaveLength(1)
    expect(emitted[0]!.fileName).toBe(APP_VERSION_FILE)
    expect(parseAppVersionFile(JSON.parse(emitted[0]!.source))).toBe(tag!.attrs!.content)
    expect(tag!.attrs!.content).toBe(appVersionOf(BUILD))
  })

  it('gjelder bare bygg, ikke utviklingsserveren', () => {
    expect(appVersionPlugin().apply).toBe('build')
  })
})
