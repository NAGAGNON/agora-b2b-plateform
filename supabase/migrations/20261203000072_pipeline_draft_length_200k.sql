-- Le mémoire technique complet dépasse 40 000 caractères : l'enregistrement (et donc le PDF) échouait.
alter table public.pipeline_items drop constraint pipeline_draft_length;
alter table public.pipeline_items add constraint pipeline_draft_length check (draft is null or char_length(draft) <= 200000);
