-- Skriftvelgerens favoritter og nylig brukte skrifter følger brukeren på tvers
-- av presentasjoner og enheter (§ 15.6 B). Begge er lister av font-id-er fra
-- katalogen i `src/domain/fonts.ts`; appen rydder dem ved hver lesing. Null
-- betyr «aldri valgt», og leses som en tom liste.
alter table public.slaids_user_settings
  add column if not exists favorite_fonts jsonb
  check (favorite_fonts is null or jsonb_typeof(favorite_fonts) = 'array');

alter table public.slaids_user_settings
  add column if not exists recent_fonts jsonb
  check (recent_fonts is null or jsonb_typeof(recent_fonts) = 'array');
