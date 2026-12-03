-- Notes rattachées à une pièce du guide de dépôt (100 à 199) en plus des étapes du parcours (0 à 6).
alter table public.application_journal drop constraint if exists application_journal_step_check;
alter table public.application_journal add constraint application_journal_step_check check (step is null or step between 0 and 6 or step between 100 and 199);

-- Délégation de pouvoir : la personne qui signe est-elle le représentant légal ? Délégation enregistrée pour être réutilisée.
alter table public.company_dc_info
  add column if not exists is_legal_rep text,
  add column if not exists legal_rep_name text,
  add column if not exists legal_rep_role text;
