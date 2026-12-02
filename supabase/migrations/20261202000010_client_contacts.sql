-- Outreach pour les clients (étape 1) : les contacts commerciaux de chaque entreprise et leur suivi (CRM).
-- Privé à l'entreprise (RLS). Aucun envoi d'e-mail ici.
create table if not exists public.client_contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text,
  email text,
  phone text,
  organization text,
  city text,
  status text not null default 'A_CONTACTER' check (status in ('A_CONTACTER','CONTACTE','A_REPONDU','INTERESSE','CLIENT','PERDU')),
  notes text,
  source text not null default 'MANUEL',
  next_action_on date,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint client_contacts_has_identity check (coalesce(name, email, organization, phone) is not null)
);
create unique index if not exists client_contacts_company_email on public.client_contacts (company_id, lower(email)) where email is not null;
create index if not exists client_contacts_company_status on public.client_contacts (company_id, status);
alter table public.client_contacts enable row level security;
create policy client_contacts_select on public.client_contacts for select using (public.is_company_member(company_id));
create policy client_contacts_insert on public.client_contacts for insert with check (public.is_company_member(company_id));
create policy client_contacts_update on public.client_contacts for update using (public.is_company_member(company_id)) with check (public.is_company_member(company_id));
create policy client_contacts_delete on public.client_contacts for delete using (public.is_company_member(company_id));
