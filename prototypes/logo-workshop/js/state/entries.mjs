/*
 * Det galleriet viser: hvert originalforslag, fulgt av de lagrede variantene
 * av det. Begge deler har egen ID, og alt annet i verkstedet behandler dem likt.
 *
 * @typedef {{ id: string, name: string, family: string, concept: import('../concepts/index.mjs').Concept, base: Record<string, number>, isVariant: boolean }} Entry
 */
import { completeValues, conceptById, concepts, originalValues } from '../concepts/index.mjs'
import { feedback, verdictOf, view } from './store.mjs'

const fromConcept = (concept) => ({
  id: concept.id,
  name: concept.name,
  family: concept.family,
  concept,
  base: originalValues(concept),
  isVariant: false,
})

const fromVariant = ({ id, concept: conceptId, values }) => {
  const concept = conceptById(conceptId)
  return concept && { ...fromConcept(concept), id, base: completeValues(concept, values), isVariant: true }
}

/** @returns {Entry[]} */
export const allEntries = () => {
  const variants = feedback().variants.map(fromVariant).filter(Boolean)
  return concepts.flatMap((concept) => [fromConcept(concept), ...variants.filter((v) => v.concept === concept)])
}

export const entryById = (id) => allEntries().find((entry) => entry.id === id)

/** Galleriet etter filtrene. Rekkefølgen er alltid ID-ens, aldri en rangering. */
export const visibleEntries = () => {
  const { family, onlyFavorites, showRejected } = view()
  return allEntries().filter((entry) => {
    const verdict = verdictOf(entry.id)
    return (
      (family === 'alle' || entry.family === family) &&
      (!onlyFavorites || verdict.favorite) &&
      (showRejected || !verdict.rejected)
    )
  })
}

/** Justeringene slik de står nå: lagret utgangspunkt pluss påbegynte endringer. */
export const currentValues = (entry) => completeValues(entry.concept, { ...entry.base, ...feedback().drafts[entry.id] })

/** Bare verdiene som skiller seg fra `from`. */
export const changes = (concept, values, from = originalValues(concept)) =>
  Object.fromEntries(Object.entries(completeValues(concept, values)).filter(([key, value]) => value !== from[key]))
