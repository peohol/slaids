-- Henvisningsstilen hører til hver presentasjon (schemaVersion 30), ikke til
-- brukeren. Brukerinnstillingen `citation_style` er fra nå bare standardvalget
-- for nye presentasjoner. Se `src/domain/citationStyle.ts`.
--
-- 1. En trigger sørger for at hvert lagret dokument har `citationStyle`:
--    - En eldre app (fra før v30) kjenner ikke feltet og lagrer uten det. Da
--      settes det radens forrige verdi inn igjen.
--    - En ny rad uten feltet (eldre app) får eierens standardvalg, slik en ny
--      presentasjon gjør i den nye appen.
--    - Et delt øyeblikksbilde uten feltet får dokumentets stil.
--    Triggeren heter slik at den kjører før `slaids_presentations_touch`, så
--    versjonsnummeret følger det som faktisk lagres.
-- 2. Alle eksisterende dokumenter og delte øyeblikksbilder – også i
--    papirkurven og i delte mapper – får stilen de viser i dag: eierens valg.
--    Kjøres flere ganger uten å endre noe som allerede har feltet. Et endret
--    dokument får nytt versjonsnummer, så en editor som har det åpent, får en
--    konflikt i stedet for å skrive over; «sist endret» står urørt, fordi
--    ingen har endret presentasjonen.

create or replace function public.slaids_presentations_citation_style()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  style text;
begin
  if jsonb_typeof(new.document) = 'object'
     and coalesce(new.document ->> 'citationStyle', '') not in ('numbered', 'author-year') then
    if tg_op = 'UPDATE' and jsonb_typeof(old.document) = 'object' then
      style := old.document ->> 'citationStyle';
    end if;
    if style is null or style not in ('numbered', 'author-year') then
      select s.citation_style into style
        from public.slaids_user_settings s
       where s.owner_id = new.owner_id;
    end if;
    new.document := new.document
      || jsonb_build_object('citationStyle', coalesce(style, 'numbered'));
  end if;

  if jsonb_typeof(new.shared_document) = 'object'
     and coalesce(new.shared_document ->> 'citationStyle', '') not in ('numbered', 'author-year') then
    new.shared_document := new.shared_document
      || jsonb_build_object('citationStyle', coalesce(new.document ->> 'citationStyle', 'numbered'));
  end if;

  return new;
end;
$$;

revoke all on function public.slaids_presentations_citation_style() from public;
revoke all on function public.slaids_presentations_citation_style() from anon;
revoke all on function public.slaids_presentations_citation_style() from authenticated;

drop trigger if exists slaids_presentations_citation_style on public.slaids_presentations;
create trigger slaids_presentations_citation_style
  before insert or update on public.slaids_presentations
  for each row
  execute function public.slaids_presentations_citation_style();

-- Overgangen. `slaids_presentations_touch` er av mens den kjører, så
-- versjonsnummeret økes her og «sist endret» står.
alter table public.slaids_presentations disable trigger slaids_presentations_touch;

with frozen as (
  select p.id,
         case
           when p.document ->> 'citationStyle' in ('numbered', 'author-year') then p.document ->> 'citationStyle'
           else coalesce(
             (select s.citation_style from public.slaids_user_settings s where s.owner_id = p.owner_id),
             'numbered'
           )
         end as style
    from public.slaids_presentations p
   where jsonb_typeof(p.document) = 'object'
     and (
       coalesce(p.document ->> 'citationStyle', '') not in ('numbered', 'author-year')
       or (
         jsonb_typeof(p.shared_document) = 'object'
         and coalesce(p.shared_document ->> 'citationStyle', '') not in ('numbered', 'author-year')
       )
     )
)
update public.slaids_presentations p
   set document = p.document || jsonb_build_object('citationStyle', f.style),
       shared_document = case
         when jsonb_typeof(p.shared_document) = 'object'
              and coalesce(p.shared_document ->> 'citationStyle', '') not in ('numbered', 'author-year')
           then p.shared_document || jsonb_build_object('citationStyle', f.style)
         else p.shared_document
       end,
       version = case
         when coalesce(p.document ->> 'citationStyle', '') not in ('numbered', 'author-year') then p.version + 1
         else p.version
       end
  from frozen f
 where f.id = p.id;

alter table public.slaids_presentations enable trigger slaids_presentations_touch;
