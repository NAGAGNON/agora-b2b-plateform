-- Le mémoire rempli par rubriques doit pouvoir être enregistré par les membres (droits par colonne).
grant insert (memoir_data), update (memoir_data) on public.pipeline_items to authenticated;

-- Délégation de pouvoir : la personne qui signe est-elle le représentant légal ? Représentant enregistré pour être réutilisé.
alter table public.company_dc_info
  add column if not exists is_legal_rep text,
  add column if not exists legal_rep_name text,
  add column if not exists legal_rep_role text;
