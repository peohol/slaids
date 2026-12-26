/*
 * Kjøres med `node --test prototypes/logo-workshop/logo-workshop.test.mjs` (ikke en del av Slaids' egne tester).
 * Passer på det som ikke synes før det er for sent: ID-er, ytterverdier og filformatet.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { concepts, families, originalValues } from './js/concepts/index.mjs'
import { bounds, CANVAS, flatten, place } from './js/geometry/measure.mjs'
import { completeIdentity, defaultIdentity, describeIdentity, FITS, identityIcon, identityLockup, identityMark, measures } from './js/identity/identity.mjs'
import { contrast, palettes, SURFACES } from './js/identity/palettes.mjs'
import { LETTERINGS, typefaces, WEIGHTS } from './js/identity/typefaces.mjs'
import { file, lockup, symbol, wordmark } from './js/render.mjs'
import { fromJson, merge, toJson, toMarkdown } from './js/state/exchange.mjs'
import { emptyFeedback } from './js/state/store.mjs'

const EDGE = 0.01

function assertInside({ paths, width, height }, what) {
  assert.ok(paths.length > 0, `${what} er tom`)
  for (const d of paths) assert.doesNotMatch(d, /NaN|Infinity|undefined/, what)
  const box = bounds(paths)
  assert.ok(box.x0 >= -EDGE && box.y0 >= -EDGE && box.x1 <= width + EDGE && box.y1 <= height + EDGE, `${what} stikker utenfor`)
}

test('hvert forslag har unik ID i en kjent familie, og alle tekster', () => {
  assert.equal(new Set(concepts.map(({ id }) => id)).size, concepts.length)
  assert.equal(new Set(concepts.map(({ name }) => name)).size, concepts.length)
  for (const { id, family, name, idea, strengths, weaknesses, controls } of concepts) {
    assert.match(id, /^[A-Z]\d{2}$/)
    assert.ok(families.some((f) => f.id === family), id)
    for (const text of [name, idea, strengths, weaknesses]) assert.ok(text?.trim(), id)
    assert.ok(controls.length > 0, id)
    for (const { key, value, min, max } of controls) assert.ok(value >= min && value <= max, `${id} ${key}`)
  }
})

test('alle kombinasjoner av ytterverdier gir hele tegninger på lerretet', () => {
  for (const concept of concepts) {
    const original = originalValues(concept)
    const combinations = concept.controls.reduce(
      (all, { key, min, max }) => all.flatMap((values) => [values, { ...values, [key]: min }, { ...values, [key]: max }]),
      [original],
    )
    for (const values of combinations) {
      const what = `${concept.id} ${JSON.stringify(values)}`
      const mark = symbol(concept, values)
      assert.equal(mark.width, CANVAS)
      assertInside(mark, what)
      assertInside(lockup(concept, values), `${what} med navn`)
      if (concept.wordmark) assertInside(wordmark(concept, values), `${what} ordmerke`)
    }
  }
})

test('G14 er nøyaktig: kvadrat på 5 × 5 ruter, med mellomrom, sideluft og radius lik halve høyden', () => {
  const { paths } = symbol(concepts.find(({ id }) => id === 'G14'), {})
  const [upper, lower] = paths.map((d) => bounds([d]))
  const all = bounds(paths)
  const height = upper.y1 - upper.y0
  assert.equal(all.width, all.height)
  assert.equal(lower.y1 - lower.y0, height)
  assert.equal(lower.y0 - upper.y1, height / 2)
  assert.equal(upper.x0 - all.x0, height / 2)
  assert.equal(all.x1 - lower.x1, height / 2)
  for (const d of paths) assert.deepEqual([...d.matchAll(/A(\S+) (\S+)/g)].map(([, rx, ry]) => [Number(rx), Number(ry)]), [[height / 2, height / 2]])
})

test('den eksporterte SVG-filen har bare fylte flater', () => {
  const svg = file(symbol(concepts[0], {}), { title: 'A & B <c>' })
  assert.match(svg, /<title id="title">A &amp; B &lt;c&gt;<\/title>/)
  assert.doesNotMatch(svg, /stroke|mask|clip-path|<image|<text/)
})

test('punkter etter det første i en M blir linjer, som i SVG', () => {
  assert.equal(place('M0 0 10 0 5 8V2Z', {}), 'M0 0L10 0L5 8V2Z')
})

test('paletter og skrifter har faste, unike ID-er og navn', () => {
  for (const [list, pattern] of [[palettes, /^P\d{2}$/], [typefaces, /^T\d{2}$/]]) {
    assert.equal(new Set(list.map(({ id }) => id)).size, list.length)
    assert.equal(new Set(list.map(({ name }) => name)).size, list.length)
    for (const { id, name, idea } of list) {
      assert.match(id, pattern)
      assert.ok(name && idea, id)
    }
  }
})

test('alle paletter er tydelige på alle flater: 3 : 1 for formene og 4,5 : 1 for navnet', () => {
  for (const { id, surfaces } of palettes) {
    for (const [surface] of SURFACES) {
      const colors = surfaces[surface]
      for (const color of Object.values(colors)) assert.match(color, /^#[0-9a-f]{6}$/, id)
      for (const role of ['upper', 'lower']) assert.ok(contrast(colors[role], colors.ground) >= 3, `${id} ${surface} ${role}`)
      assert.ok(contrast(colors.text, colors.ground) >= 4.5, `${id} ${surface} navnet`)
    }
  }
})

test('alle skrifter gir hele logoer ved alle ytterverdier', () => {
  for (const { id: typeface } of typefaces) {
    for (const [letters] of LETTERINGS) {
      for (const [weight] of WEIGHTS) {
        for (const [extreme, fit] of [['value', 'free'], ['min', 'free'], ['max', 'free'], ...FITS.slice(1).map(([key]) => ['max', key])]) {
          const identity = completeIdentity({ fit, typeface, letters, weight, ...Object.fromEntries(measures.map((measure) => [measure.key, measure[extreme]])) })
          const art = identityLockup(identity, 'light')
          assertInside(art, `${typeface} ${letters} ${weight} ${extreme}`)
          assert.equal(art.paths.length, art.fills.length)
        }
      }
    }
  }
})

test('navnet flukter nøyaktig med symbolet når det står på linje eller i full høyde', () => {
  for (const { id: typeface } of typefaces) {
    for (const [fit, ruler, letter] of [['line', 2, 3], ['full', 0, 1]]) {
      const { paths } = identityLockup(completeIdentity({ typeface, letters: 'slaids', fit }), 'light')
      const mark = bounds(paths.slice(0, 2))
      // Prikken i i-en er ikke med: bare stammen som står på grunnlinjen.
      const rings = flatten(paths[2 + letter]).filter((ring) => ring.some(([, y]) => Math.abs(y - mark.y1) < EDGE))
      assert.ok(rings.length > 0, `${typeface} ${fit} står ikke på underkanten`)
      const top = Math.min(...rings.flat().map(([, y]) => y))
      assert.ok(Math.abs(top - (mark.y0 + (ruler * mark.height) / 5)) < EDGE * 2, `${typeface} ${fit}`)
    }
  }
})

test('en fargefil har fargene i seg, og én overgang for hele symbolet', () => {
  const blended = palettes.find(({ blend }) => blend)
  const svg = file(identityMark(completeIdentity({ palette: blended.id }), 'light'), { title: 'Slaids' })
  assert.equal(svg.match(/<linearGradient/g).length, 1)
  assert.equal(svg.match(/fill="url\(#/g).length, 2)
  assert.match(svg, new RegExp(blended.surfaces.light.upper))
  assert.doesNotMatch(file(identityIcon(completeIdentity({ palette: palettes[1].id })), { title: 'Slaids' }), /currentColor|undefined|linearGradient/)
})

test('ukjente og ugyldige valg blir standard', () => {
  assert.deepEqual(completeIdentity({ palette: 'P99', typeface: 3, letters: 'x', weight: 7, size: 'stor', blend: 'ja', colors: { light: { upper: 'red' }, annet: {} } }), defaultIdentity)
})

test('en kombinasjon lagret før en innstilling fantes, kan fortsatt vises og beskrives', () => {
  const old = { palette: 'P14', typeface: 'T06', letters: 'slaids', weight: 1, size: 4, space: 1, tracking: 0 }
  assert.deepEqual(describeIdentity(old), describeIdentity(completeIdentity(old)))
  assert.equal(completeIdentity(old).fit, 'free')
  assertInside(identityLockup(completeIdentity(old), 'light'), 'eldre kombinasjon')
})

const [first, second] = concepts
const sample = () => ({
  ...emptyFeedback(),
  verdicts: { [first.id]: { favorite: true, rating: 4, comment: 'Fin\nform' }, [second.id]: { rejected: true }, [`${first.id}-v2`]: { rating: 5 } },
  variants: [{ id: `${first.id}-v2`, concept: first.id, values: { ...originalValues(first), [first.controls[0].key]: first.controls[0].max } }],
  drafts: { [second.id]: { [second.controls[0].key]: second.controls[0].min } },
  highest: { [first.id]: 2, K: 3 },
  identity: completeIdentity({ palette: 'P05', typeface: 'T08' }),
  identities: [{ id: 'K03', ...completeIdentity({ palette: 'P02', weight: 2, blend: true, colors: { brand: { ground: '#102030' } } }) }],
})

test('en eksportert fil gir de samme tilbakemeldingene tilbake', () => {
  const { feedback, unknown } = fromJson(toJson(sample()))
  assert.equal(unknown, 0)
  assert.deepEqual(feedback, sample())
  assert.deepEqual(merge(emptyFeedback(), feedback), sample())
  assert.deepEqual(merge(sample(), feedback), sample())
})

test('en ulik variant med samme ID får neste nummer, og vurderingen følger med', () => {
  const incoming = sample()
  incoming.variants[0].values[first.controls[0].key] = first.controls[0].min
  const merged = merge(sample(), incoming)
  assert.deepEqual(merged.variants.map(({ id }) => id), [`${first.id}-v2`, `${first.id}-v3`])
  assert.equal(merged.highest[first.id], 3)
  assert.equal(merged.verdicts[`${first.id}-v3`].rating, 5)
})

test('en ulik kombinasjon med samme ID får neste nummer, og vurderingen følger med', () => {
  const incoming = sample()
  incoming.identities[0].size = 3
  incoming.verdicts.K03 = { comment: 'Større navn' }
  const merged = merge(sample(), incoming)
  assert.deepEqual(merged.identities.map(({ id, size }) => [id, size]), [['K03', defaultIdentity.size], ['K04', 3]])
  assert.equal(merged.highest.K, 4)
  assert.equal(merged.verdicts.K04.comment, 'Større navn')
})

test('fremmede og ødelagte filer avvises med forklaring', () => {
  assert.throws(() => fromJson('{'), /gyldig JSON/)
  assert.throws(() => fromJson('{"a":1}'), /ikke eksportert/)
  const odd = JSON.stringify({ format: 'slaids-logoverksted', version: 1, verdicts: { Z99: { rating: 3 }, [first.id]: { rating: 9 } }, variants: [null, { id: 'x' }] })
  const { feedback, unknown } = fromJson(odd)
  assert.equal(unknown, 3)
  assert.deepEqual(feedback, emptyFeedback())
})

test('teksten til Claude har med vurdering, kommentar og verdier', () => {
  const text = toMarkdown(sample())
  assert.match(text, new RegExp(`### ${first.id} .*favoritt.*4 av 5`))
  assert.match(text, /> Fin\n> form/)
  assert.match(text, /## Forkastet/)
  assert.match(text, /```json/)
  assert.match(text, /Valgt nå: P05 .*T08 /)
  assert.match(text, /### K03\n\nP02 .*tyngre vekt.*bakgrunn på merkeflate #102030/)
  assert.match(toMarkdown(emptyFeedback()), /Ingen forslag er vurdert ennå/)
})
