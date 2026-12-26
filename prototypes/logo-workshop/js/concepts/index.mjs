/*
 * Alle logoforslagene. Et nytt forslag legges til i filen for familien sin,
 * med neste ledige nummer. Resten av verkstedet finner det selv.
 *
 * En ID er permanent: den brukes i vurderinger, kommentarer og eksporterte
 * filer, og skal aldri gjenbrukes for et annet forslag, heller ikke når det
 * første er fjernet.
 *
 * @typedef {Record<string, number>} Values
 * @typedef {object} Concept
 * @property {string} id
 * @property {string} name
 * @property {string} family
 * @property {string} idea          Designideen
 * @property {string} strengths
 * @property {string} weaknesses
 * @property {import('./controls.mjs').Control[]} controls
 * @property {number} [scale]        Fast skala, for forslag der målene skal være hele tall
 * @property {(values: Values) => string[]} draw      Symbolet, én sti per flate
 * @property {(values: Values) => string[]} [wordmark] Eget ordmerke (typografiske forslag)
 */
import soner from './a-soner.mjs'
import geometriskS from './b-geometrisk-s.mjs'
import negativtRom from './c-negativt-rom.mjs'
import flater from './d-flater.mjs'
import typografi from './e-typografi.mjs'
import fri from './f-fri.mjs'
import toLysbilder from './g-to-lysbilder.mjs'

export { families } from './families.mjs'

/**
 * Familien er første bokstav i ID-en, så den kan ikke komme i utakt med den.
 *
 * @type {Concept[]}
 */
export const concepts = [soner, geometriskS, negativtRom, flater, typografi, fri, toLysbilder]
  .flat()
  .map((concept) => ({ ...concept, family: concept.id[0] }))

const byId = new Map(concepts.map((concept) => [concept.id, concept]))
export const conceptById = (id) => byId.get(id)

export const originalValues = ({ controls }) => Object.fromEntries(controls.map(({ key, value }) => [key, value]))

/** Fyller ut med originalens verdier og holder alt innenfor grensene. Ukjente navn faller bort. */
export const completeValues = ({ controls }, values = {}) =>
  Object.fromEntries(
    controls.map(({ key, value, min, max }) => {
      const given = Number(values[key])
      return [key, values[key] != null && Number.isFinite(given) ? Math.min(max, Math.max(min, given)) : value]
    }),
  )
