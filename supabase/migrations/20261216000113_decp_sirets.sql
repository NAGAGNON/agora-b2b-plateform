-- Noms officiels des SIRET rencontrés dans les données essentielles de la commande publique (DECP)
create table if not exists public.decp_sirets (
  siret text primary key check (siret ~ '^\d{14}$'),
  name text,
  nature text,
  checked_at timestamptz not null default now()
);
alter table public.decp_sirets enable row level security;
revoke all on public.decp_sirets from anon, authenticated;
