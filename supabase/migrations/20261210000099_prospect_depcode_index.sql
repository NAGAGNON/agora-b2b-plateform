-- La sélection des entreprises à présenter dépassait le délai maximal pour les zones très peuplées
-- (Île-de-France : aucune entreprise présentée pour vanessa dupont le 10/12). Index sur le département
-- calculé depuis le code postal, limité aux entreprises joignables.
create index if not exists outreach_prospects_depcode_email_idx on public.outreach_prospects (public.dep_code(postal_code))
  where status = 'ACTIVE' and email is not null and email <> '' and linkprob2b_company_id is null;
