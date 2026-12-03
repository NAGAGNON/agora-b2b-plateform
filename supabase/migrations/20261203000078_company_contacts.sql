-- Message à une entreprise inscrite, SANS compte : réservé aux entreprises arrivées depuis un e-mail
-- de prospection (campagne « Visibilité »). L'entreprise le reçoit par e-mail et répond directement.
create table if not exists public.company_contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 120),
  company text not null check (char_length(company) between 2 and 160),
  email text not null check (char_length(email) between 5 and 254),
  phone text check (phone is null or char_length(phone) <= 30),
  message text not null check (char_length(message) between 10 and 2000),
  outreach_recipient_id uuid references public.outreach_recipients (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists company_contacts_company_idx on public.company_contacts (company_id, created_at desc);
alter table public.company_contacts enable row level security;
drop policy if exists company_contacts_select on public.company_contacts;
create policy company_contacts_select on public.company_contacts for select to authenticated using (
  public.is_staff() or public.is_company_member(company_id)
);
revoke insert, update, delete on public.company_contacts from anon, authenticated;
