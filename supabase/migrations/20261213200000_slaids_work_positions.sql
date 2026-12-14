-- Slaids: arbeidsposisjonen – hvor brukeren sist var (IMPLEMENTATION_PLAN.md
-- § 21, «Arbeidsposisjon»; docs/NEXT_MULTI_DEVICE_REALTIME.md del A).
--
-- Én rad per bruker: i biblioteket, eller i en presentasjon på en bestemt
-- slide. Appen leser raden når den starter, så den åpner der brukeren sist
-- var, også på en annen enhet. Det er navigasjonstilstand, ikke
-- presentasjonsdata, og den står derfor i en egen tabell ved siden av
-- dokumentene og innstillingene, uten fremmednøkkel til presentasjonen: en
-- presentasjon som er slettet eller i søppelkassen, gir biblioteket, og appen
-- retter raden selv.
--
-- Bare en ny tabell, så eldre appversjoner merker ingenting. Samme tilgangsregel
-- som alle andre Slaids-tabeller (§ 43.1): en aktiv Slaids-bruker når nøyaktig
-- sin egen rad. Bare objekter med `slaids_`-prefiks opprettes; ingenting globalt
-- berøres.

create table if not exists public.slaids_work_positions (
  owner_id        uuid primary key references auth.users (id) on delete cascade,
  surface         text not null check (surface in ('library', 'presentation')),
  presentation_id text check (presentation_id is null or length(presentation_id) between 1 and 200),
  slide_id        text check (slide_id is null or length(slide_id) between 1 and 200),
  updated_at      timestamptz not null default now(),
  -- Biblioteket peker ikke på noe, en presentasjon alltid på en presentasjon.
  constraint slaids_work_positions_surface_target check (
    (surface = 'library' and presentation_id is null and slide_id is null)
    or (surface = 'presentation' and presentation_id is not null)
  )
);

alter table public.slaids_work_positions enable row level security;

revoke all on table public.slaids_work_positions from anon;
revoke all on table public.slaids_work_positions from authenticated;
grant select, insert, update, delete on table public.slaids_work_positions to authenticated;
grant select, insert, update, delete on table public.slaids_work_positions to service_role;

drop policy if exists slaids_work_positions_select on public.slaids_work_positions;
create policy slaids_work_positions_select on public.slaids_work_positions
  for select to authenticated
  using ((select auth.uid()) = owner_id and (select public.slaids_is_active_user()));

drop policy if exists slaids_work_positions_insert on public.slaids_work_positions;
create policy slaids_work_positions_insert on public.slaids_work_positions
  for insert to authenticated
  with check ((select auth.uid()) = owner_id and (select public.slaids_is_active_user()));

drop policy if exists slaids_work_positions_update on public.slaids_work_positions;
create policy slaids_work_positions_update on public.slaids_work_positions
  for update to authenticated
  using ((select auth.uid()) = owner_id and (select public.slaids_is_active_user()))
  with check ((select auth.uid()) = owner_id and (select public.slaids_is_active_user()));

drop policy if exists slaids_work_positions_delete on public.slaids_work_positions;
create policy slaids_work_positions_delete on public.slaids_work_positions
  for delete to authenticated
  using ((select auth.uid()) = owner_id and (select public.slaids_is_active_user()));
