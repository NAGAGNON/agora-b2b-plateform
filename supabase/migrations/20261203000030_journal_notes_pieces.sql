-- Notes rattachées à une pièce du guide de dépôt (100 à 199) en plus des étapes du parcours (0 à 6).
alter table public.application_journal drop constraint if exists application_journal_step_check;
alter table public.application_journal add constraint application_journal_step_check check (step is null or step between 0 and 6 or step between 100 and 199);

