-- Rollback for 20261213200000_slaids_work_positions.sql. NOT a migration.
--
-- Lives outside `supabase/migrations/` on purpose, so `deploy-migrations.sh`
-- never runs it. Fjerner arbeidsposisjonene – appen starter da i biblioteket –
-- og raden i historikken, så migrasjonen kan kjøres på nytt senere.

begin;

drop table if exists public.slaids_work_positions;

delete from public.slaids_migrations where version = '20261213200000';

commit;
