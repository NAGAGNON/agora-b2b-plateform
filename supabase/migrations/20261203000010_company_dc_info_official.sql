-- DC1 / DC2 conformes aux formulaires officiels : rubriques manquantes (siège social, PME, registre
-- professionnel, exercices comptables, assurances, décennale, adresse internet des preuves).
alter table public.company_dc_info
  add column if not exists head_office text,
  add column if not exists is_sme text,
  add column if not exists registry text,
  add column if not exists fiscal_year_end text,
  add column if not exists last_fiscal_year text,
  add column if not exists insurance text,
  add column if not exists decennale text,
  add column if not exists proof_url text;
