/**
 * De skrivende verktøyene for nøkkelbilder (IMPLEMENTATION_PLAN.md § 24.2 M).
 *
 *  - `set_keyframes` erstatter hele sekvensen på en slide.
 *  - `edit_keyframes` utfører en liste med handlinger, alle eller ingen.
 *  - `manage_keyframe_presets` endrer presentasjonens hurtiginnstillinger.
 *
 * Alle er tynne innpakninger over domenekommandoene editoren bruker. Skjemaene
 * avviser et kall med feil form før kommandoene ser det; hva et element kan ha,
 * og hva som finnes på sliden, avgjør kommandoene.
 */

import { z } from 'zod'
import {
  addKeyframePreset,
  applyKeyframePreset,
  clearHighlight,
  deleteKeyframe,
  deleteKeyframePreset,
  duplicateKeyframe,
  hideElements,
  highlightElements,
  insertKeyframe,
  KEYFRAME_SCOPES,
  moveKeyframe,
  revealElements,
  revealOneByOne,
  setElementMotion,
  setElementValues,
  setKeyframeEntry,
  setKeyframes,
  updateKeyframePreset,
  type KeyframeInput,
} from '../../domain/commands'
import {
  ELEMENT_ALIGNMENTS,
  ELEMENT_CLASSES,
  ELEMENT_PROPERTIES,
  HORIZONTAL_EDGES,
  KEYFRAME_DEFAULT_EASING,
  KEYFRAME_DEFAULT_MS,
  KEYFRAME_EASINGS,
  KEYFRAME_MAX_DELAY_MS,
  KEYFRAME_MAX_MS,
  KEYFRAME_MAX_WAIT_MS,
  MAX_KEYFRAME_PRESET_NAME_CHARS,
  MAX_KEYFRAME_PRESETS,
  MAX_KEYFRAMES,
  VERTICAL_EDGES,
} from '../../domain/keyframes/model'
import { slideElements } from '../../domain/keyframes/elements'
import { levelOf, motionElements, valuesOnOwners } from '../../domain/keyframes/levels'
import { slideKeyframes } from '../../domain/keyframes/pose'
import { BUILT_IN_KEYFRAME_PRESETS } from '../../domain/keyframes/presets'
import { keyframeWarnings, type KeyframeWarning } from '../../domain/keyframes/warnings'
import { findSlide } from '../../domain/presentation'
import { err, ok, type Result } from '../../domain/result'
import type { Presentation } from '../../domain/types'
import { defineOperation, expectedRevisionSchema, presentationIdSchema, slideIdSchema } from '../operation'
import { mutatePresentation, type Mutation } from '../presentation'
import type { AgentResult } from '../types'
import {
  keyframeIndex,
  keyframeRefSchema,
  keyframeViews,
  presetViews,
  type KeyframePresetView,
  type KeyframeRef,
  type KeyframeView,
} from './keyframesView'

/* ------------------------------------------------------------------ *
 * Skjema
 * ------------------------------------------------------------------ */

/** Romslig nok til id-ene Slaids lager selv, også dem omregningen av eldre trinn gir (`<slideId>#start`). */
const MAX_KEYFRAME_ID_CHARS = 100

const slideSchema = slideIdSchema.describe('Id-en til en vanlig slide eller en inndeling, forsiden inkludert. Miniapper, videoslides og avledede sider har ingen nøkkelbilder.')

const elementIdSchema = z.string().min(1).describe('`elementId` fra `elements` i inspect_slide.')
const elementIdsSchema = z.array(elementIdSchema).min(1).describe('Ett eller flere elementer.')

const milliseconds = (max: number) => z.number().int().min(0).max(max)
const easingSchema = z.enum(KEYFRAME_EASINGS)
const EASING_TEXT = 'Hastighetsforløpet. `spring` går litt over målet og legger seg til ro; opasitet og skriving bruker da `ease-out`.'

const opacitySchema = z.number().min(0).max(1)
const xSchema = z.union([z.number().int(), z.enum(HORIZONTAL_EDGES)])
const ySchema = z.union([z.number().int(), z.enum(VERTICAL_EDGES)])
const alignSchema = z.enum(ELEMENT_ALIGNMENTS)
const panelSchema = z.enum(['up', 'down'])

const VALUE_TEXT = {
  opacity: '0–1, i steg på 0.1. Ganges med opasiteten til elementene over.',
  x: 'Forskyvning mot høyre i slidens piksler (1600 × 900), negativt mot venstre, eller `left`/`right` for rett utenfor den kanten.',
  y: 'Forskyvning nedover i slidens piksler, negativt oppover, eller `top`/`bottom` for rett utenfor den kanten.',
  align: 'Justeringen til slidetittelen eller tittelpanelet.',
  panel: '`down` trekker tittelpanelet ned bak innholdet, så det ikke synes; `up` er vanlig plass.',
  written: '`false`: teksten er ikke skrevet ennå. Går den til `true` i neste nøkkelbilde, skrives den tegn for tegn.',
} as const

/** Verdiene slik de oppgis i en hel tilstand. Utelatt er den ordinære verdien. */
const valueFields = {
  opacity: opacitySchema.optional().describe(VALUE_TEXT.opacity),
  x: xSchema.optional().describe(VALUE_TEXT.x),
  y: ySchema.optional().describe(VALUE_TEXT.y),
  align: alignSchema.optional().describe(VALUE_TEXT.align),
  panel: panelSchema.optional().describe(VALUE_TEXT.panel),
  written: z.boolean().optional().describe(VALUE_TEXT.written),
}

/** De samme verdiene som en endring. Utelatt er urørt, `null` er den ordinære verdien. */
const valueChangesSchema = z.strictObject({
  opacity: opacitySchema.nullable().optional().describe(VALUE_TEXT.opacity),
  x: xSchema.nullable().optional().describe(VALUE_TEXT.x),
  y: ySchema.nullable().optional().describe(VALUE_TEXT.y),
  align: alignSchema.nullable().optional().describe(VALUE_TEXT.align),
  panel: panelSchema.nullable().optional().describe(VALUE_TEXT.panel),
  written: z.boolean().nullable().optional().describe(VALUE_TEXT.written),
})

const DURATION_TEXT = `Millisekunder, 0–${KEYFRAME_MAX_MS}; 0 er momentant.`
const WAIT_TEXT = `Bare ved \`auto\`: ventetiden etter at forrige overgang er ferdig, 0–${KEYFRAME_MAX_WAIT_MS} ms.`
const START_TEXT = '`click` venter på neste trykk. `auto` går videre av seg selv.'
const DELAY_TEXT = `Ventetid før elementet begynner, 0–${KEYFRAME_MAX_DELAY_MS} ms.`

const keyframeInputSchema = z
  .strictObject({
    keyframeId: z.string().min(1).max(MAX_KEYFRAME_ID_CHARS).optional().describe('Id-en til et nøkkelbilde som finnes, for å beholde det. Utelatt gir et nytt.'),
    entry: z
      .strictObject({
        start: z.enum(['click', 'auto']).optional().describe(`${START_TEXT} Utelatt: \`click\`.`),
        waitMs: milliseconds(KEYFRAME_MAX_WAIT_MS).optional().describe(WAIT_TEXT),
        durationMs: milliseconds(KEYFRAME_MAX_MS).optional().describe(`${DURATION_TEXT} Utelatt: ${KEYFRAME_DEFAULT_MS}.`),
        easing: easingSchema.optional().describe(`${EASING_TEXT} Utelatt: \`${KEYFRAME_DEFAULT_EASING}\`.`),
      })
      .optional()
      .describe('Overgangen inn til nøkkelbildet fra det forrige. Ubrukt på det første.'),
    elements: z
      .record(
        elementIdSchema,
        z.strictObject({
          ...valueFields,
          motion: z
            .strictObject({
              durationMs: milliseconds(KEYFRAME_MAX_MS).optional().describe(DURATION_TEXT),
              easing: easingSchema.optional().describe(EASING_TEXT),
              delayMs: milliseconds(KEYFRAME_MAX_DELAY_MS).optional().describe(DELAY_TEXT),
            })
            .optional()
            .describe('Egen timing for elementet inn til nøkkelbildet. Utelatte felt følger `entry`.'),
        }),
      )
      .optional()
      .describe('Elementene som avviker fra den ordinære utformingen, etter `elementId`. Et element eller felt som utelates, er ordinært – aldri «som i forrige nøkkelbilde».'),
  })
  .describe('Hvordan hele sliden ser ut på ett tidspunkt.')

const keyframeField = keyframeRefSchema.describe(
  'Id-en eller nummeret til nøkkelbildet (1 er det første). Et nummer gjelder sekvensen slik handlingene før denne har gjort den.',
)
const scopeField = z
  .enum(KEYFRAME_SCOPES)
  .default('this')
  .describe('`this`: bare dette nøkkelbildet. `following`: dette og alle etter. `all`: alle.')

const shortcutFields = {
  keyframe: keyframeField.optional().describe('Nøkkelbildet kommandoen brukes på, etter id eller nummer. Utelatt: det siste.'),
  into: z.enum(['new', 'this']).default('new').describe('`new` lager et nytt nøkkelbilde etter det, `this` endrer det selv.'),
}

const keyframeActionSchema = z
  .discriminatedUnion('kind', [
    z
      .strictObject({ kind: z.literal('reveal'), elementIds: elementIdsSchema, ...shortcutFields })
      .describe('Avdekk: elementene er skjult til og med nøkkelbildet og vises i det nye.'),
    z.strictObject({ kind: z.literal('hide'), elementIds: elementIdsSchema, ...shortcutFields }).describe('Skjul elementene fra og med det nye nøkkelbildet.'),
    z
      .strictObject({ kind: z.literal('highlight'), elementIds: elementIdsSchema, ...shortcutFields })
      .describe('Fremhev elementene ved å dempe alt annet synlig innhold.'),
    z.strictObject({ kind: z.literal('clear-highlight'), ...shortcutFields }).describe('Opphev fremhevingen: alt synlig innhold får full opasitet.'),
    z
      .strictObject({
        kind: z.literal('reveal-one-by-one'),
        elementIds: elementIdsSchema.optional().describe('Elementene i rekkefølgen de skal vises. Utelatt: alt innhold på sliden, i lesefølge.'),
      })
      .describe('Avdekk ett element per trykk.'),
    z
      .strictObject({
        kind: z.literal('insert'),
        after: keyframeField.nullable().optional().describe('Nøkkelbildet det nye skal stå etter, etter id eller nummer. null: først. Utelatt: sist.'),
      })
      .describe('Et nytt nøkkelbilde med samme tilstand som det foregående. På en slide uten nøkkelbilder: den ordinære utformingen.'),
    z.strictObject({ kind: z.literal('duplicate'), keyframe: keyframeField }).describe('En kopi rett etter, med overgang og egen timing.'),
    z
      .strictObject({ kind: z.literal('move'), keyframe: keyframeField, to: z.number().int().min(1).describe('Nummeret nøkkelbildet skal få.') })
      .describe('Flytt nøkkelbildet. Overgangen følger med.'),
    z.strictObject({ kind: z.literal('delete'), keyframe: keyframeField }).describe('Slett nøkkelbildet. De andre er urørt.'),
    z
      .strictObject({
        kind: z.literal('set-values'),
        keyframe: keyframeField,
        elements: z
          .record(elementIdSchema, valueChangesSchema)
          .describe('Endringene, etter `elementId`. Utelatte felt er urørt; null gir den ordinære verdien.'),
        scope: scopeField,
      })
      .describe('Endre enkeltverdier uten å røre de andre.'),
    z
      .strictObject({
        kind: z.literal('set-motion'),
        keyframe: keyframeField,
        elementIds: elementIdsSchema,
        motion: z
          .strictObject({
            durationMs: milliseconds(KEYFRAME_MAX_MS).nullable().optional().describe(DURATION_TEXT),
            easing: easingSchema.nullable().optional().describe(EASING_TEXT),
            delayMs: milliseconds(KEYFRAME_MAX_DELAY_MS).nullable().optional().describe(DELAY_TEXT),
          })
          .nullable()
          .describe('Utelatte felt er urørt; null for et felt eller for alt følger nøkkelbildet.'),
        scope: scopeField,
      })
      .describe('Gi elementer egen timing inn til nøkkelbildet.'),
    z
      .strictObject({
        kind: z.literal('set-entry'),
        keyframe: keyframeField,
        start: z.enum(['click', 'auto']).nullable().optional().describe(START_TEXT),
        waitMs: milliseconds(KEYFRAME_MAX_WAIT_MS).nullable().optional().describe(WAIT_TEXT),
        durationMs: milliseconds(KEYFRAME_MAX_MS).nullable().optional().describe(DURATION_TEXT),
        easing: easingSchema.nullable().optional().describe(EASING_TEXT),
      })
      .describe('Endre overgangen inn til nøkkelbildet. Utelatte felt er urørt; null gir standardverdien.'),
    z
      .strictObject({
        kind: z.literal('apply-preset'),
        keyframe: keyframeField,
        elementIds: elementIdsSchema,
        presetId: z.string().min(1).describe('Id-en til en innebygd hurtiginnstilling, eller `presetId` fra `keyframePresets` i get_presentation.'),
        scope: scopeField,
      })
      .describe('Kopier verdiene fra en hurtiginnstilling til elementene.'),
  ])
  .describe('Én handling.')

type KeyframeAction = z.output<typeof keyframeActionSchema>

/* ------------------------------------------------------------------ *
 * Felles
 * ------------------------------------------------------------------ */

/** Handlinger i ett kall. Rikelig til å bygge en full sekvens fra bunnen. */
const MAX_ACTIONS = 200

const PROPERTIES_TEXT = `Elementklassen avgjør hva som kan settes: ${ELEMENT_CLASSES.map(
  (elementClass) => `\`${elementClass}\` har ${ELEMENT_PROPERTIES[elementClass].join(', ')}`,
).join('; ')}.`

export interface KeyframesWritten {
  presentationId: string
  slideId: string
  revision: string
  /** Sekvensen slik den ble lagret, som i inspect_slide. */
  keyframes: KeyframeView[]
  /** Det validate_slide ville sagt om den. */
  warnings: KeyframeWarning[]
}

function keyframesWritten(presentation: Presentation, slideId: string): Result<Mutation<Omit<KeyframesWritten, 'revision'>>> {
  const slide = findSlide(presentation, slideId)!
  return ok({
    presentation,
    value: {
      presentationId: presentation.id,
      slideId,
      keyframes: keyframeViews(presentation, slide),
      warnings: keyframeWarnings(presentation, slide),
    },
  })
}

/**
 * Det agenten har satt på hvert element, skrevet på elementet som bærer
 * egenskapen, som i editoren (`valuesOnOwners`). Har to navn på samme objekt
 * fått ulike verdier, finnes det ikke noe riktig svar, så kallet avvises.
 */
function onOwners<V extends Parameters<typeof valuesOnOwners>[1][string]>(
  presentation: Presentation,
  slideId: string,
  states: Readonly<Record<string, V>>,
): Result<Record<string, V>> {
  const slide = findSlide(presentation, slideId)
  const placed = valuesOnOwners(slide ? slideElements(slide, presentation.theme) : [], states)
  if ('states' in placed) return ok(placed.states)
  const { property, elementId, ownerId } = placed.conflict
  return err(
    'INVALID_KEYFRAMES',
    `Elementet er samme objekt som et annet (\`sameAs\` i inspect_slide), og de to har fått ulik ${property}. Sett ${property} bare på ownerId.`,
    { slideId, elementId, ownerId },
  )
}

/** Handlingene utført i rekkefølge på samme dokument. En avvisning sier hvilken som stanset, og ingenting lagres. */
function runActions<Action>(
  presentation: Presentation,
  actions: readonly Action[],
  run: (current: Presentation, action: Action) => Result<Presentation>,
): Result<Presentation> {
  let current = presentation
  for (const [actionIndex, action] of actions.entries()) {
    const applied = run(current, action)
    if (!applied.ok) return err(applied.error.code, applied.error.message, { ...applied.error.details, actionIndex })
    current = applied.value
  }
  return ok(current)
}

/* ------------------------------------------------------------------ *
 * set_keyframes
 * ------------------------------------------------------------------ */

export const setKeyframesOperation = defineOperation({
  name: 'set_keyframes',
  summary: `Erstatt alle nøkkelbildene på en slide. Hvert nøkkelbilde sier hvordan sliden ser ut på ett tidspunkt, og Slaids lager bevegelsen mellom dem. Tom liste fjerner nøkkelbildene. Bruk edit_keyframes for å avdekke, fremheve eller endre enkeltdeler; dette verktøyet er for en sekvens du har tenkt ut i sin helhet. Hvert nøkkelbilde er fullstendig: et element som skal være skjult i tre nøkkelbilder, må stå som skjult i alle tre. ${PROPERTIES_TEXT} Nøkkelbilder endrer aldri layout, tekst eller fit, og PDF og vanlige miniatyrer viser alt innhold.`,
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    slideId: slideSchema,
    keyframes: z.array(keyframeInputSchema).max(MAX_KEYFRAMES).describe(`Hele sekvensen i rekkefølge, høyst ${MAX_KEYFRAMES} nøkkelbilder.`),
  }),
  run(context, input): Promise<AgentResult<KeyframesWritten>> {
    return mutatePresentation(context, input, (presentation) => {
      const keyframes: KeyframeInput[] = []
      for (const [keyframeIndex, { keyframeId, entry, elements }] of input.keyframes.entries()) {
        const placed = onOwners(presentation, input.slideId, elements ?? {})
        if (!placed.ok) return err(placed.error.code, placed.error.message, { ...placed.error.details, keyframeIndex })
        const { start, ...timing } = entry ?? {}
        keyframes.push({ id: keyframeId, entry: { ...timing, ...(start === 'auto' ? { start } : {}) }, elements: placed.value })
      }
      const written = setKeyframes(presentation, { slideId: input.slideId, keyframes })
      return written.ok ? keyframesWritten(written.value, input.slideId) : written
    })
  },
})

/* ------------------------------------------------------------------ *
 * edit_keyframes
 * ------------------------------------------------------------------ */

function runKeyframeAction(presentation: Presentation, slideId: string, action: KeyframeAction): Result<Presentation> {
  const slide = findSlide(presentation, slideId)
  if (!slide) return err('SLIDE_NOT_FOUND', 'Fant ikke sliden.', { slideId })
  /** `edit` med id-en til nøkkelbildet, eller avvisningen av pekeren. */
  const at = (ref: KeyframeRef, edit: (keyframeId: string) => Result<Presentation>): Result<Presentation> => {
    const index = keyframeIndex(slide, ref)
    return index.ok ? edit(slideKeyframes(slide)[index.value].id) : index
  }
  const atOptional = (ref: KeyframeRef | undefined, edit: (keyframeId?: string) => Result<Presentation>): Result<Presentation> =>
    ref === undefined ? edit() : at(ref, edit)

  switch (action.kind) {
    case 'reveal':
    case 'hide':
    case 'highlight': {
      const command = { reveal: revealElements, hide: hideElements, highlight: highlightElements }[action.kind]
      const { elementIds, into } = action
      return atOptional(action.keyframe, (keyframeId) => command(presentation, { slideId, keyframeId, elementIds, into }))
    }
    case 'clear-highlight':
      return atOptional(action.keyframe, (keyframeId) => clearHighlight(presentation, { slideId, keyframeId, into: action.into }))
    case 'reveal-one-by-one':
      return revealOneByOne(presentation, { slideId, elementIds: action.elementIds })
    case 'insert':
      if (action.after === null) return insertKeyframe(presentation, { slideId, after: null })
      return atOptional(action.after, (after) => insertKeyframe(presentation, { slideId, after }))
    case 'duplicate':
      return at(action.keyframe, (keyframeId) => duplicateKeyframe(presentation, { slideId, keyframeId }))
    case 'move':
      return at(action.keyframe, (keyframeId) => moveKeyframe(presentation, { slideId, keyframeId, index: action.to - 1 }))
    case 'delete':
      return at(action.keyframe, (keyframeId) => deleteKeyframe(presentation, { slideId, keyframeId }))
    case 'set-values':
      return at(action.keyframe, (keyframeId) => {
        const elements = onOwners(presentation, slideId, action.elements)
        return elements.ok ? setElementValues(presentation, { slideId, keyframeId, elements: elements.value, scope: action.scope }) : elements
      })
    case 'set-motion': {
      // Som i editoren: timingen gjelder alt som er samme objekt. En ukjent id beholdes, så kommandoen avviser den.
      const elements = slideElements(slide, presentation.theme)
      const elementIds = action.elementIds.flatMap((id) => {
        const level = levelOf(elements, id)
        return level.length > 0 ? motionElements([level]) : [id]
      })
      return at(action.keyframe, (keyframeId) =>
        setElementMotion(presentation, { slideId, keyframeId, elementIds, motion: action.motion, scope: action.scope }),
      )
    }
    case 'set-entry': {
      const { kind: _kind, keyframe, ...entry } = action
      return at(keyframe, (keyframeId) => setKeyframeEntry(presentation, { slideId, keyframeId, entry }))
    }
    case 'apply-preset': {
      const { elementIds, presetId, scope } = action
      return at(action.keyframe, (keyframeId) => applyKeyframePreset(presentation, { slideId, keyframeId, elementIds, presetId, scope }))
    }
  }
}

const BUILT_IN_TEXT = BUILT_IN_KEYFRAME_PRESETS.map(({ id, values }) => {
  const covered = Object.entries(values).map(([property, value]) => `${property} ${value}`)
  return `\`${id}\` (${covered.join(', ')})`
}).join(', ')

export const editKeyframesOperation = defineOperation({
  name: 'edit_keyframes',
  summary: `Lag og endre nøkkelbilder på en slide med en liste handlinger, utført i rekkefølge: alle, eller ingen hvis én avvises (\`actionIndex\` i feilen sier hvilken). Begynn med hurtigkommandoene \`reveal\`, \`hide\`, \`highlight\`, \`clear-highlight\` og \`reveal-one-by-one\`; de lager nøkkelbildene selv, også det første. De andre handlingene er for finjustering. En endring gjelder bare nøkkelbildet den er gjort i, med mindre \`scope\` sier noe annet. ${PROPERTIES_TEXT} Er to elementer samme objekt (\`sameAs\` i inspect_slide), sett egenskapene begge har, bare på det \`sameAs\` peker på. Innebygde hurtiginnstillinger, der klassen står i id-en og \`object\` også passer \`title\`: ${BUILT_IN_TEXT}.`,
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    slideId: slideSchema,
    actions: z.array(keyframeActionSchema).min(1).max(MAX_ACTIONS).describe('Handlingene i rekkefølge.'),
  }),
  run(context, input): Promise<AgentResult<KeyframesWritten>> {
    return mutatePresentation(context, input, (presentation) => {
      const edited = runActions(presentation, input.actions, (current, action) => runKeyframeAction(current, input.slideId, action))
      return edited.ok ? keyframesWritten(edited.value, input.slideId) : edited
    })
  },
})

/* ------------------------------------------------------------------ *
 * manage_keyframe_presets
 * ------------------------------------------------------------------ */

const presetIdSchema = z.string().min(1).describe('`presetId` fra `keyframePresets` i get_presentation.')
const presetNameSchema = z.string().trim().min(1).max(MAX_KEYFRAME_PRESET_NAME_CHARS).describe('Navnet slik det vises i editoren.')
const presetClassSchema = z.enum(ELEMENT_CLASSES).describe(`Hva slags elementer den er for. ${PROPERTIES_TEXT}`)
const presetValuesSchema = z
  .strictObject(valueFields)
  .describe('Egenskapene den omfatter, minst én. Utelatte egenskaper står urørt når den brukes, så ordinære verdier må skrives ut.')

const presetActionSchema = z
  .discriminatedUnion('kind', [
    z
      .strictObject({ kind: z.literal('create'), name: presetNameSchema, elementClass: presetClassSchema, values: presetValuesSchema })
      .describe('Lag en ny, sist i listen.'),
    z
      .strictObject({
        kind: z.literal('update'),
        presetId: presetIdSchema,
        name: presetNameSchema.optional(),
        elementClass: presetClassSchema.optional(),
        values: presetValuesSchema.optional().describe('Erstatter alt den omfatter.'),
      })
      .describe('Endre navn, klasse eller verdier. Utelatte felt er urørt.'),
    z.strictObject({ kind: z.literal('delete'), presetId: presetIdSchema }).describe('Slett den.'),
  ])
  .describe('Én handling.')

export interface KeyframePresetsWritten {
  presentationId: string
  revision: string
  /** Presentasjonens egne hurtiginnstillinger etterpå. */
  keyframePresets: KeyframePresetView[]
}

export const manageKeyframePresetsOperation = defineOperation({
  name: 'manage_keyframe_presets',
  summary: `Lag, endre og slett presentasjonens egne hurtiginnstillinger: navngitte verdier for nøkkelbilder, som brukes med \`apply-preset\` i edit_keyframes. Handlingene utføres i rekkefølge: alle, eller ingen hvis én avvises. Verdiene kopieres når en innstilling brukes, så en endring her påvirker aldri nøkkelbilder som finnes. De innebygde kan ikke endres. Høyst ${MAX_KEYFRAME_PRESETS} egne. Lag bare en ny når de samme verdiene skal brukes flere steder.`,
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    actions: z.array(presetActionSchema).min(1).max(MAX_ACTIONS).describe('Handlingene i rekkefølge.'),
  }),
  run(context, input): Promise<AgentResult<KeyframePresetsWritten>> {
    return mutatePresentation(context, input, (presentation) => {
      const edited = runActions(presentation, input.actions, (current, action) => {
        switch (action.kind) {
          case 'create':
            return addKeyframePreset(current, { name: action.name, elementClass: action.elementClass, values: action.values })
          case 'update':
            return updateKeyframePreset(current, action)
          case 'delete':
            return deleteKeyframePreset(current, action)
        }
      })
      if (!edited.ok) return edited
      return ok({ presentation: edited.value, value: { presentationId: edited.value.id, keyframePresets: presetViews(edited.value) } })
    })
  },
})

export const keyframeOperations = [setKeyframesOperation, editKeyframesOperation, manageKeyframePresetsOperation]
