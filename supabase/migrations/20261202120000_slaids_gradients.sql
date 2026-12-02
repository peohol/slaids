-- Slaids: brukernes egne gradienter (IMPLEMENTATION_PLAN.md § 14.1, gradientbiblioteket).
--
-- En lagret gradient er et navn og en gradientdefinisjon (JSON, kontrollert av
-- appen ved hver lesing og skriving). Den er privat: bare eieren ser, endrer og
-- sletter den. Ingen presentasjon peker hit – et valg fra biblioteket kopierer
-- definisjonen inn i presentasjonen, så en endret eller slettet gradient her
-- endrer ingenting som alt er laget.
--
-- Samme tilgangsregel som temamalene og alle andre Slaids-tabeller (§ 43.1):
-- alt krever en aktiv Slaids-bruker. Bare objekter med `slaids_`-prefiks
-- opprettes; ingenting globalt berøres.

create table if not exists public.slaids_gradients (
  id          text primary key check (length(id) between 1 and 100),
  owner_id    uuid not null references auth.users (id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 80),
  -- Høyst 64 farger (`MAX_GRADIENT_STOPS`): en gradient er liten.
  gradient    jsonb not null check (
    jsonb_typeof(gradient) = 'object'
    and octet_length(gradient::text) <= 16384
  ),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists slaids_gradients_owner_idx
  on public.slaids_gradients (owner_id);

alter table public.slaids_gradients enable row level security;

revoke all on table public.slaids_gradients from anon;
revoke all on table public.slaids_gradients from authenticated;
grant select, insert, update, delete on table public.slaids_gradients to authenticated;
grant select, insert, update, delete on table public.slaids_gradients to service_role;

drop policy if exists slaids_gradients_select on public.slaids_gradients;
create policy slaids_gradients_select on public.slaids_gradients
  for select to authenticated
  using ((select auth.uid()) = owner_id and (select public.slaids_is_active_user()));

drop policy if exists slaids_gradients_insert on public.slaids_gradients;
create policy slaids_gradients_insert on public.slaids_gradients
  for insert to authenticated
  with check ((select auth.uid()) = owner_id and (select public.slaids_is_active_user()));

drop policy if exists slaids_gradients_update on public.slaids_gradients;
create policy slaids_gradients_update on public.slaids_gradients
  for update to authenticated
  using ((select auth.uid()) = owner_id and (select public.slaids_is_active_user()))
  with check ((select auth.uid()) = owner_id and (select public.slaids_is_active_user()));

drop policy if exists slaids_gradients_delete on public.slaids_gradients;
create policy slaids_gradients_delete on public.slaids_gradients
  for delete to authenticated
  using ((select auth.uid()) = owner_id and (select public.slaids_is_active_user()));
