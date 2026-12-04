// @vitest-environment node
/**
 * Overgangen til henvisningsstil per presentasjon, prøvd mot Postgres.
 *
 * Migrasjonen `20261204200000_slaids_citation_style_per_deck` skal fryse
 * stilen hver eksisterende presentasjon og deling viser i dag (eierens valg),
 * ikke røre et dokument som allerede har sin egen, kunne kjøres to ganger, og
 * deretter verne feltet mot en eldre app som lagrer uten det. Til slutt: et
 * skifte av standardvalget endrer ingen av de gamle presentasjonene.
 */

import type { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { as, insertAuthUsers, migratedDatabase, migrationFiles, rowsAs, type Caller } from './database'

const MIGRATION = '20261204200000_slaids_citation_style_per_deck.sql'
const PEDER = 'dab4f04f-cc4c-46b1-854e-3c8b17341966'
const ANNA = '11111111-1111-4111-8111-111111111111'
const anna: Caller = { role: 'authenticated', userId: ANNA }
const OLD_DOC = `'{"schemaVersion": 29, "title": "Gammel"}'::jsonb`

interface Row {
  id: string
  document: { citationStyle?: string; title?: string }
  shared_document: { citationStyle?: string } | null
  version: number
  updated_at: string
}

let db: PGlite

async function rows(): Promise<Map<string, Row>> {
  const result = await db.query<Row>(
    'select id, document, shared_document, version::int as version, updated_at::text as updated_at from public.slaids_presentations order by id',
  )
  return new Map(result.rows.map((row) => [row.id, row]))
}

function styleOf(map: Map<string, Row>, id: string): [string | undefined, string | undefined] {
  const row = map.get(id)
  return [row?.document.citationStyle, row?.shared_document?.citationStyle]
}

beforeAll(async () => {
  const before = migrationFiles().filter((file) => file < MIGRATION)
  db = await migratedDatabase(
    insertAuthUsers([
      { id: PEDER, email: 'peder@example.no' },
      { id: ANNA, email: 'anna@example.no' },
    ]),
    { migrations: before },
  )
  await db.exec(`
    insert into public.slaids_users (user_id, role, created_by) values ('${ANNA}', 'user', '${PEDER}');
    insert into public.slaids_user_settings (owner_id, autocorrect, citation_style) values ('${ANNA}', '[]'::jsonb, 'author-year');
    insert into public.slaids_user_settings (owner_id, autocorrect, citation_style) values ('${PEDER}', '[]'::jsonb, 'numbered');
    insert into public.slaids_folders (id, owner_id, name, is_shared) values ('fl_delt', '${ANNA}', 'Delt mappe', true);
    -- Annas presentasjoner: privat, delt alene, i en delt mappe, i papirkurven,
    -- og én den nye appen alt har lagret med eget valg.
    insert into public.slaids_presentations (id, owner_id, title, document) values ('a_privat', '${ANNA}', 'Privat', ${OLD_DOC});
    insert into public.slaids_presentations (id, owner_id, title, document, is_shared, share_token, shared_document)
      values ('a_delt', '${ANNA}', 'Delt', ${OLD_DOC}, true, gen_random_uuid(), ${OLD_DOC});
    insert into public.slaids_presentations (id, owner_id, title, folder_id, document, shared_document)
      values ('a_mappe', '${ANNA}', 'I mappe', 'fl_delt', ${OLD_DOC}, ${OLD_DOC});
    insert into public.slaids_presentations (id, owner_id, title, document, deleted_at)
      values ('a_kurv', '${ANNA}', 'I kurven', ${OLD_DOC}, now());
    insert into public.slaids_presentations (id, owner_id, title, document)
      values ('a_valgt', '${ANNA}', 'Valgt', '{"schemaVersion": 30, "citationStyle": "numbered"}'::jsonb);
    insert into public.slaids_presentations (id, owner_id, title, document) values ('p_privat', '${PEDER}', 'Peders', ${OLD_DOC});
    -- «Sist endret» fra før, så det kan sees at overgangen ikke flytter den.
    update public.slaids_presentations set updated_at = '2026-01-01T00:00:00Z';
  `)
}, 60_000)

afterAll(async () => {
  await db?.close()
})

describe('henvisningsstil per presentasjon', () => {
  it('fryser stilen hver presentasjon og deling viser i dag, og står over et eget valg', async () => {
    const before = await rows()
    await db.exec(readFileSync(join(process.cwd(), 'supabase', 'migrations', MIGRATION), 'utf8'))
    const after = await rows()

    expect(styleOf(after, 'a_privat')).toEqual(['author-year', undefined])
    expect(styleOf(after, 'a_delt')).toEqual(['author-year', 'author-year'])
    expect(styleOf(after, 'a_mappe')).toEqual(['author-year', 'author-year'])
    expect(styleOf(after, 'a_kurv')).toEqual(['author-year', undefined])
    expect(styleOf(after, 'a_valgt')).toEqual(['numbered', undefined])
    expect(styleOf(after, 'p_privat')).toEqual(['numbered', undefined])

    // Resten av dokumentet er det samme.
    expect(after.get('a_privat')?.document.title).toBe('Gammel')
    // Et endret dokument får nytt versjonsnummer (konfliktvern); et urørt
    // beholder sitt. «Sist endret» står for alle.
    for (const [id, row] of after) {
      const old = before.get(id)!
      expect(row.version, id).toBe(id === 'a_valgt' ? old.version : old.version + 1)
      expect(row.updated_at, id).toBe(old.updated_at)
    }
  })

  it('kan kjøres en gang til uten å endre noe', async () => {
    const before = await rows()
    await db.exec(readFileSync(join(process.cwd(), 'supabase', 'migrations', MIGRATION), 'utf8'))
    expect(await rows()).toEqual(before)
  })

  it('setter valget inn igjen når en eldre app lagrer eller deler uten det', async () => {
    await as(db, anna, async (tx) => {
      // En vanlig redigering fra en app som ikke kjenner feltet.
      await tx.query(
        `update public.slaids_presentations set document = '{"schemaVersion": 29, "title": "Redigert"}'::jsonb where id = 'a_privat'`,
      )
      // Ny deling fra den samme appen: øyeblikksbildet uten feltet.
      await tx.query(
        `update public.slaids_presentations set document = '{"schemaVersion": 29}'::jsonb, shared_document = '{"schemaVersion": 29}'::jsonb where id = 'a_delt'`,
      )
      // En ny presentasjon fra den samme appen får eierens standardvalg.
      await tx.query(
        `insert into public.slaids_presentations (id, owner_id, title, document) values ('a_ny', '${ANNA}', 'Ny', '{"schemaVersion": 29}'::jsonb)`,
      )
    }, { commit: true })

    const after = await rows()
    expect(after.get('a_privat')?.document).toEqual({ schemaVersion: 29, title: 'Redigert', citationStyle: 'author-year' })
    expect(styleOf(after, 'a_delt')).toEqual(['author-year', 'author-year'])
    expect(styleOf(after, 'a_ny')).toEqual(['author-year', undefined])
  })

  it('lar den nye appen skifte valget for én presentasjon', async () => {
    await as(db, anna, async (tx) => {
      await tx.query(
        `update public.slaids_presentations set document = document || '{"citationStyle": "numbered"}'::jsonb where id = 'a_privat'`,
      )
    }, { commit: true })
    expect(styleOf(await rows(), 'a_privat')).toEqual(['numbered', undefined])
  })

  it('endrer ingen gamle presentasjoner eller delinger når standardvalget skiftes etterpå', async () => {
    const before = await rows()
    await as(db, anna, async (tx) => {
      await tx.query(`update public.slaids_user_settings set citation_style = 'numbered' where owner_id = '${ANNA}'`)
    }, { commit: true })
    expect(await rows()).toEqual(before)
    expect(
      await rowsAs(db, anna, `select id from public.slaids_presentations where document ->> 'citationStyle' = 'author-year' order by id`),
    ).toEqual([{ id: 'a_delt' }, { id: 'a_kurv' }, { id: 'a_mappe' }, { id: 'a_ny' }])
  })
})
