-- Mémoire technique rempli par rubriques (équipe, matériel, méthode, planning…) : données conservées
-- pour reprendre le formulaire ; le texte du mémoire (draft) est régénéré à chaque enregistrement.
alter table public.pipeline_items add column if not exists memoir_data jsonb;
-- Liste des principales prestations des trois dernières années (montant, date, destinataire), réutilisée d'une candidature à l'autre.
alter table public.company_dc_info add column if not exists references_list jsonb;
