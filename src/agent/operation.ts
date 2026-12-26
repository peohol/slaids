/**
 * How an operation is declared.
 *
 * One helper so every operation is described the same way: a name, a line a
 * tool listing can show, whether it writes, a Zod schema and an implementation
 * that only ever sees input that already matched the schema.
 *
 * The shared id schemas below carry their own descriptions, which is what makes
 * a generated MCP tool definition readable without a second, hand-written copy
 * of the same documentation.
 */

import { z } from 'zod'
import { FOLDER_NAME_MAX_LENGTH } from '../persistence/library'
import type { AgentContext, AgentOperation, AgentResult, AgentScope } from './types'

export function defineOperation<Schema extends z.ZodType, Output>(operation: {
  name: string
  summary: string
  mutates: boolean
  /** Every scope a caller must hold. Not optional — see `AgentOperation`. */
  scopes: readonly [AgentScope, ...AgentScope[]]
  input: Schema
  /** Only when the published contract is narrower than what the function takes. */
  transportInput?: z.ZodType
  /** Feltene som er filer klienten overfører; se `AgentOperation`. */
  fileParams?: readonly (keyof z.input<Schema> & string)[]
  /** `false` når skrivingen aldri ødelegger noe; se `AgentOperation`. */
  destructive?: false
  run: (context: AgentContext, input: z.output<Schema>) => Promise<AgentResult<Output>>
}): AgentOperation<z.output<Schema>, Output> {
  return operation
}

export const presentationIdSchema = z
  .string()
  .min(1)
  .describe('Id-en til presentasjonen operasjonen gjelder.')

/**
 * A whole number that may also arrive as the digits a query string carries.
 *
 * The raw-binary transport puts its fields in the query string, because the
 * body is the file (see `server/agent/body.ts`), and a query string has only
 * strings in it. The transport deliberately coerces nothing — it does not know
 * which operation asked for which field, and a transport that guessed types
 * would be a second, looser grammar beside the schemas.
 *
 * So the *field* says it, once, where the field is declared: a number, or the
 * digits of one. The published contract is still a number — that is what a
 * JSON or MCP caller sends, and what comes out either way.
 */
export const wholeNumberSchema = z.union([
  z.number().int(),
  z
    .string()
    .regex(/^\d+$/, 'Må være et heltall.')
    .transform((digits) => Number(digits)),
])

export const slideIdSchema = z.string().min(1).describe('Id-en til sliden.')

export const nodeIdSchema = z
  .string()
  .min(1)
  .describe('Id-en til sonen i slidens layouttre. En sone med innhold er alltid et blad.')

export const subfieldIdSchema = z
  .string()
  .min(1)
  .describe('Id-en til tekstfeltet inne i innholdet, fra inspect_slide.')

/**
 * The reading a mutation is written against.
 *
 * Optional, because a caller that reads and writes in one go has nothing to be
 * stale about. A caller that reads, thinks and comes back sends the revision it
 * read: if the presentation moved on in the meantime it gets a `CONFLICT` and
 * can read again, instead of quietly overwriting whoever wrote first.
 */
export const expectedRevisionSchema = z
  .string()
  .min(1)
  .optional()
  .describe(
    'Revisjonen fra get_presentation eller inspect_slide. Er presentasjonen endret siden da, avvises kallet med CONFLICT i stedet for å overskrive.',
  )

/** What happens to content a structural change would otherwise destroy. */
export const dispositionSchema = z
  .enum(['sandbox', 'delete'])
  .default('sandbox')
  .describe('`sandbox` tar vare på innhold som fortrenges, `delete` forkaster det.')

/**
 * Where in the library a presentation lives.
 *
 * `null` is the root, and it is a value rather than an absence: a move has to be
 * able to say "out of every folder", and an omitted field would say "leave it
 * where it is". Which of the two an operation wants is the operation's own
 * choice — `create_presentation` allows the omission, `move_presentation` does
 * not — so this schema carries the id and the two of them add the rest.
 */
export const folderIdSchema = z
  .string()
  .min(1)
  .describe('Id-en til en mappe i biblioteket, fra list_folders.')

/**
 * What a folder may be called.
 *
 * Every bound here is the library's own, restated so the *contract* carries it:
 * the length comes from `FOLDER_NAME_MAX_LENGTH`, and the trim and the
 * non-emptiness are what `createFolder` does with it. That is deliberately not
 * the rule written twice — `createFolder` decides, this publishes — and the
 * direction matters. A schema that were stricter than the library would refuse
 * names the editor stores happily; a library stricter than the schema would
 * promise a caller something it then rejects. Importing the number is what makes
 * the second impossible, and the first is a matter of not inventing a rule here.
 */
export const folderNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(FOLDER_NAME_MAX_LENGTH)
  .describe('Navnet på mappen, slik det vises i biblioteket.')

export const assetIdSchema = z.string().min(1).describe('Id-en til en fil i presentasjonen.')

export const ASSET_NAME_MAX_LENGTH = 200

export const aiGeneratedSchema = z
  .boolean()
  .describe('`true` når bildet er laget av en bildegenerator. Slaids kan ikke se det selv, og lagrer det du oppgir. Utelat når du ikke vet.')

export const assetNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(ASSET_NAME_MAX_LENGTH)
  .describe('Filnavnet som vises i Slaids.')
