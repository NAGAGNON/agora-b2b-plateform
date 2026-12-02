-- DC1 / DC2 remplis directement sur le site : les informations administratives de l'entreprise,
-- saisies une fois et réutilisées pour toutes ses candidatures. Privé à l'entreprise (RLS).
-- La signature n'est PAS stockée ici : elle reste sur l'appareil de la personne.
create table if not exists public.company_dc_info (
  company_id uuid primary key references public.companies(id) on delete cascade,
  street text,
  postal_code text,
  city text,
  siret text,
  legal_form text,
  email text,
  phone text,
  employees text,
  revenue_1 text,
  revenue_2 text,
  revenue_3 text,
  certifications text,
  references_text text,
  signatory_name text,
  signatory_role text,
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.company_dc_info enable row level security;
create policy company_dc_info_select on public.company_dc_info for select using (public.is_company_member(company_id));
create policy company_dc_info_insert on public.company_dc_info for insert with check (public.is_company_member(company_id));
create policy company_dc_info_update on public.company_dc_info for update using (public.is_company_member(company_id)) with check (public.is_company_member(company_id));
