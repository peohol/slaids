/**
 * Gradientbiblioteket for agentene (§ 14.1, etappe 4, og mesh-gradientene,
 * § 14.2): se de innebygde og brukerens egne gradienter, og lagre, endre og
 * slette de egne.
 *
 * Ingenting her er en ny regel. Biblioteket er det samme som i fargevelgeren,
 * lest fra det samme lageret (`GradientLibraryRepository`) med den samme
 * kontrollen av navn og definisjon (`validateLibraryGradient`,
 * `validateGradientChange`). Gradientene er private: bare eieren ser, endrer og
 * sletter dem, så en agent gjør ikke noe her som andre ser.
 *
 * Et valg fra biblioteket er en kopi, som i editoren: en agent bruker en
 * gradient ved å sende definisjonen (`gradient`) til et fargefelt, for
 * eksempel `set_section_colors`. Ingen presentasjon peker hit, så en gradient
 * som senere endres eller slettes, endrer ingenting som alt er laget.
 */

import { z } from 'zod'
import {
  GRADIENT_NAME_MAX,
  builtInGradients,
  normalizeLibraryFill,
  validateGradientChange,
  validateLibraryGradient,
  type LibraryGradient,
  type SavedGradient,
} from '../../domain/gradientLibrary'
import { newSavedGradientId } from '../../domain/ids'
import type { GradientFill } from '../../domain/fill'
import { RepositoryNotFoundError } from '../../persistence/repository'
import { agentGradientSchema } from '../fill'
import { defineOperation } from '../operation'
import { storageFailure } from '../presentation'
import { agentErr, agentOk, type AgentContext, type AgentGradientLibrary, type AgentResult } from '../types'

/* ------------------------------------------------------------------ *
 * En gradient i biblioteket, slik en agent leser den
 * ------------------------------------------------------------------ */

export interface GradientView {
  id: string
  name: string
  /** Innebygd (fast, kan ikke endres) eller brukerens egen. */
  builtIn: boolean
  /** Definisjonen i sin lagrede form – den samme formen fargefeltene tar. */
  gradient: GradientFill
  updatedAt: string | null
}

function gradientView(entry: LibraryGradient | SavedGradient, builtIn: boolean): GradientView {
  return {
    id: entry.id,
    name: entry.name,
    builtIn,
    gradient: entry.gradient,
    updatedAt: 'updatedAt' in entry ? entry.updatedAt : null,
  }
}

const isBuiltIn = (id: string) => builtInGradients().some((entry) => entry.id === id)

function unavailable<T>(): AgentResult<T> {
  return agentErr('GRADIENT_LIBRARY_UNAVAILABLE', 'Denne Slaids-installasjonen har ikke noe gradientbibliotek.')
}

function notFound<T>(id: string): AgentResult<T> {
  return agentErr(
    'GRADIENT_NOT_FOUND',
    isBuiltIn(id)
      ? 'De innebygde gradientene kan ikke endres eller slettes. Lagre en kopi med save_gradient.'
      : 'Fant ikke gradienten blant brukerens egne. Den kan være slettet.',
    { gradientId: id },
  )
}

/** Kjør `run` mot biblioteket, og gjør lagerets feil om til agentens. */
async function withLibrary<T>(
  context: AgentContext,
  failure: string,
  details: Record<string, unknown>,
  run: (library: AgentGradientLibrary) => Promise<AgentResult<T>>,
): Promise<AgentResult<T>> {
  const library = context.gradientLibrary
  if (!library) return unavailable()
  try {
    return await run(library)
  } catch (error) {
    if (error instanceof RepositoryNotFoundError && typeof details.gradientId === 'string') {
      return notFound(details.gradientId)
    }
    return storageFailure(error, failure, details)
  }
}

// Grensen gjelder navnet slik det lagres, etter at mellomrom er ryddet
// (`normalizeGradientName`), som i editoren – ikke råteksten.
const nameSchema = z.string().describe(`Navnet i biblioteket, høyst ${GRADIENT_NAME_MAX} tegn.`)

const gradientIdSchema = z.string().min(1).describe('Id-en til en egen gradient, fra list_gradients.')

/** Et navn som ikke holder etter at mellomrom er ryddet: samme regel som editoren. */
const invalidName = <T,>(): AgentResult<T> => agentErr('INVALID_INPUT', 'Gradienten må ha et navn.')

/** Definisjonen i sin lagrede form, eller domenets forklaring på hvorfor den ikke holder. */
function storedGradient(input: unknown): AgentResult<GradientFill> {
  const normalized = normalizeLibraryFill(input)
  return normalized.ok ? agentOk(normalized.value) : agentErr('INVALID_INPUT', normalized.message)
}

/* ------------------------------------------------------------------ *
 * list_gradients
 * ------------------------------------------------------------------ */

export const listGradientsOperation = defineOperation({
  name: 'list_gradients',
  summary:
    'Gradientbiblioteket: de innebygde gradientene (lineære, radiære og mesh) og brukerens egne, med navn og full definisjon. Bruk en ved å sende `gradient` som den er til et fargefelt (for eksempel set_section_colors eller set_zone_card); presentasjonen får en egen kopi.',
  mutates: false,
  scopes: ['presentations:read'],
  input: z.strictObject({}),
  run(context): Promise<AgentResult<{ gradients: GradientView[] }>> {
    return withLibrary(context, 'Kunne ikke hente gradientbiblioteket.', {}, async (library) => {
      const own = await library.repository.listGradients(library.owner)
      return agentOk({
        gradients: [
          ...builtInGradients().map((entry) => gradientView(entry, true)),
          ...own.map((entry) => gradientView(entry, false)),
        ],
      })
    })
  },
})

/* ------------------------------------------------------------------ *
 * save_gradient
 * ------------------------------------------------------------------ */

export const saveGradientOperation = defineOperation({
  name: 'save_gradient',
  summary:
    'Lagre en ny gradient i brukerens eget gradientbibliotek, med et navn. Biblioteket er privat. Definisjonen lagres i sin normaliserte form, som list_gradients viser.',
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    name: nameSchema,
    gradient: agentGradientSchema.describe('Definisjonen: en lineær, radiær eller mesh-gradient, i samme form som fargefeltene tar.'),
  }),
  run(context, input): Promise<AgentResult<{ gradient: GradientView }>> {
    return withLibrary(context, 'Kunne ikke lagre gradienten.', {}, async (library) => {
      const gradient = storedGradient(input.gradient)
      if (!gradient.ok) return gradient
      const entry = validateLibraryGradient({ id: newSavedGradientId(), name: input.name, gradient: gradient.value })
      if (!entry) return invalidName()
      const saved = await library.repository.createGradient(library.owner, entry)
      return agentOk({ gradient: gradientView(saved, false) })
    })
  },
})

/* ------------------------------------------------------------------ *
 * update_gradient
 * ------------------------------------------------------------------ */

export const updateGradientOperation = defineOperation({
  name: 'update_gradient',
  summary:
    'Endre en egen gradient i biblioteket: navnet, definisjonen eller begge. Presentasjoner som alt har brukt den, endres ikke – de har sin egen kopi. De innebygde kan ikke endres.',
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    gradientId: gradientIdSchema,
    name: nameSchema.optional(),
    gradient: agentGradientSchema.optional().describe('Hele den nye definisjonen. Utelatt beholder den som står.'),
  }),
  run(context, input): Promise<AgentResult<{ gradient: GradientView }>> {
    const details = { gradientId: input.gradientId }
    return withLibrary(context, 'Kunne ikke endre gradienten.', details, async (library) => {
      if (isBuiltIn(input.gradientId)) return notFound(input.gradientId)
      if (input.name === undefined && input.gradient === undefined) {
        return agentErr('INVALID_INPUT', 'Oppgi et nytt navn, en ny definisjon eller begge.', details)
      }
      const gradient = input.gradient === undefined ? null : storedGradient(input.gradient)
      if (gradient && !gradient.ok) return gradient
      const change = validateGradientChange({
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(gradient ? { gradient: gradient.value } : {}),
      })
      if (!change) return invalidName()
      const saved = await library.repository.updateGradient(library.owner, input.gradientId, change)
      return agentOk({ gradient: gradientView(saved, false) })
    })
  },
})

/* ------------------------------------------------------------------ *
 * delete_gradient
 * ------------------------------------------------------------------ */

export const deleteGradientOperation = defineOperation({
  name: 'delete_gradient',
  summary:
    'Slett en egen gradient fra biblioteket. Presentasjoner som har brukt den, beholder sin kopi. De innebygde kan ikke slettes.',
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({ gradientId: gradientIdSchema }),
  run(context, input): Promise<AgentResult<{ gradientId: string; deleted: true }>> {
    const details = { gradientId: input.gradientId }
    return withLibrary(context, 'Kunne ikke slette gradienten.', details, async (library) => {
      if (isBuiltIn(input.gradientId)) return notFound(input.gradientId)
      const own = await library.repository.listGradients(library.owner)
      if (!own.some((entry) => entry.id === input.gradientId)) return notFound(input.gradientId)
      await library.repository.deleteGradient(library.owner, input.gradientId)
      return agentOk({ gradientId: input.gradientId, deleted: true as const })
    })
  },
})

export const gradientOperations = [
  listGradientsOperation,
  saveGradientOperation,
  updateGradientOperation,
  deleteGradientOperation,
]
