/*
 * Lager de ferdige logofilene til en kombinasjon fra Farge og skrift.
 *
 *     node tools/lag_logofiler.mjs <mappe> '{"palette":"P14","typeface":"T06","letters":"slaids","fit":"line"}'
 *
 * PNG-filene tegnes i Chromium (Playwright), så overgangene blir like dem i SVG-filene.
 * En annen Chromium enn den Playwright har hentet, velges med PLAYWRIGHT_CHROMIUM_EXECUTABLE.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { bounds, place } from '../js/geometry/measure.mjs'
import { colorsOn, completeIdentity, identityLockup, identityMark } from '../js/identity/identity.mjs'
import { file } from '../js/render.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const [, , folder, settings] = process.argv
const identity = completeIdentity(JSON.parse(settings))
const TITLE = 'Slaids'

const write = (path, content) => {
  const target = join(folder, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
}

/** Symbolet på et kvadrat, med `cell` enheter per rute og `offset` til venstre og over. */
function squared(art, size, cell, offset = (size - 5 * cell) / 2) {
  const box = bounds(art.paths)
  const scale = (5 * cell) / box.width
  const move = { scale, dx: offset - box.x0 * scale, dy: offset - box.y0 * scale }
  const x = (v) => v * scale + move.dx
  const y = (v) => v * scale + move.dy
  const fills = art.fills.map((fill) =>
    typeof fill === 'string' ? fill : { ...fill, x1: x(fill.x1), y1: y(fill.y1), x2: x(fill.x2), y2: y(fill.y2) })
  return { paths: art.paths.map((d) => place(d, move)), fills, width: size, height: size }
}

/** Samler PNG-bilder i én ICO-fil: et hode, én oppføring per bilde, og så bildene. */
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let start = header.length
  images.forEach(({ size, image }, i) => {
    const entry = 6 + 16 * i
    header.writeUInt8(size, entry)
    header.writeUInt8(size, entry + 1)
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(image.length, entry + 8)
    header.writeUInt32LE(start, entry + 12)
    start += image.length
  })
  return Buffer.concat([header, ...images.map(({ image }) => image)])
}

const single = (art, color) => ({ ...art, fills: art.paths.map(() => color) })

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE })
const page = await browser.newPage()
async function png(svg, width, height) {
  await page.setViewportSize({ width, height })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${width}px;height:${height}px}</style>${svg}`)
  return page.screenshot({ omitBackground: true })
}

/** SVG, og PNG med gitt bredde. */
async function both(path, art, width, background = null) {
  const svg = file(art, { title: TITLE, background })
  write(`${path}.svg`, svg)
  write(`${path}.png`, await png(svg, width, Math.round((width * art.height) / art.width)))
}

const versions = [
  ['farge-lys-bakgrunn', (draw) => draw(identity, 'light')],
  ['farge-mork-bakgrunn', (draw) => draw(identity, 'brand')],
  ['svart', (draw) => single(draw(identity, 'light'), '#000000')],
  ['hvit', (draw) => single(draw(identity, 'light'), '#ffffff')],
]
for (const [name, make] of versions) {
  await both(`logo/slaids-logo-${name}`, make(identityLockup), 2400)
  await both(`symbol/slaids-symbol-${name}`, squared(make(identityMark), 1000, 200), 1000)
}

const { ground } = colorsOn(identity, 'brand')
const brandMark = identityMark(identity, 'brand')
// Plattformene runder hjørnene selv, og en maskert Android-app viser bare en sirkel i midten.
await both('app-ikon/slaids-app-ikon-1024', squared(brandMark, 1024, 128), 1024, ground)
for (const size of [512, 192, 180]) {
  write(`app-ikon/slaids-app-ikon-${size}.png`, await png(file(squared(brandMark, 1024, 128), { title: TITLE, background: ground }), size, size))
}
write('app-ikon/slaids-app-ikon-android-maskert-512.png', await png(file(squared(brandMark, 512, 56), { title: TITLE, background: ground }), 512, 512))

// Faneikonet er tegnet på hele piksler, så kantene er skarpe også i 16 og 32.
const lightMark = identityMark(identity, 'light')
const dark = colorsOn(identity, 'dark')
const darkRules = [['stop', 'stop-color'], ['path', 'fill']]
  .map(([tag, property]) => `${tag}:first-of-type{${property}:${dark.upper}}${tag}:last-of-type{${property}:${dark.lower}}`)
const favicon = file(squared(lightMark, 32, 6), { title: TITLE })
// Nettlesere med mørkt utseende får de lyse fargene. En overgang ligger i stoppene, ellers i flatene.
write('faneikon/favicon.svg', favicon.replace('</title>',
  `</title>\n  <style>@media (prefers-color-scheme:dark){${darkRules[favicon.includes('<stop') ? 0 : 1]}}</style>`))
const favicons = []
for (const [size, cell, offset] of [[16, 3, 0], [32, 6, 1], [48, 9, 1]]) {
  const image = await png(file(squared(lightMark, size, cell, offset), { title: TITLE }), size, size)
  write(`faneikon/favicon-${size}.png`, image)
  favicons.push({ size, image })
}
write('faneikon/favicon.ico', ico(favicons))
await browser.close()

const colors = ['light', 'brand'].map((surface) => [surface, colorsOn(identity, surface)])
write('LES MEG.txt', `Logoen til Slaids

logo/      Symbolet med navnet
symbol/    Symbolet alene
app-ikon/  Til telefoner og nettbrett. Hjørnene rundes av telefonen selv.
faneikon/  Det lille ikonet i nettleserfanen

SVG kan forstørres uten grense og er best til nettsider, trykk og videre arbeid.
PNG er til steder som ikke tar imot SVG. Alle har gjennomsiktig bakgrunn, bortsett fra app-ikonene.

Farger
${colors.map(([surface, c]) => `  På ${surface === 'light' ? 'lys' : 'mørk'} bakgrunn (${c.ground}): symbol fra ${c.upper} til ${c.lower}, navn ${c.text}`).join('\n')}

Bruk
  La det være minst én rute luft rundt logoen, altså halve høyden på én av formene i symbolet.
  Bruk svart eller hvit utgave der fargene ikke kan trykkes, eller på bilder og fargede flater.
  Bruk symbolet alene når logoen med navn blir lavere enn omtrent 20 piksler.
`)
