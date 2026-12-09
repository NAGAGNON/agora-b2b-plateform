-- Relance d'avancement d'une candidature commencée puis laissée de côté (2 au plus, espacées de 4 jours)
alter table public.pipeline_items
  add column if not exists progress_nudges smallint not null default 0,
  add column if not exists progress_nudged_at timestamptz;
