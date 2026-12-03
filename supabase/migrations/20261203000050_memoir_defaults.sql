-- Mémoire : ce qui ne change pas d'un marché à l'autre (équipe, matériel, environnement, sécurité, qualité)
-- est gardé au niveau de l'entreprise pour pré-remplir le mémoire suivant.
alter table public.company_dc_info add column if not exists memoir_defaults jsonb;
