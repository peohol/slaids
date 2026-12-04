alter table public.slaids_user_settings
  drop column if exists recent_fonts;

alter table public.slaids_user_settings
  drop column if exists favorite_fonts;
