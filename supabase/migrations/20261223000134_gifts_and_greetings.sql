-- Vœux de Noël et du nouvel an : un e-mail par personne et par occasion (greetings), un cadeau par entreprise (gifts).
-- Écrit par le serveur uniquement. Retour arrière : supprimer les deux tables.
create table if not exists public.greetings (
  user_id uuid not null references public.users(id) on delete cascade,
  occasion text not null check (occasion in ('noel-2026', 'nouvel-an-2027')),
  first_name text check (first_name is null or char_length(first_name) between 2 and 40),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, occasion)
);
alter table public.greetings enable row level security;
revoke all on public.greetings from anon, authenticated;

create table if not exists public.gifts (
  company_id uuid not null references public.companies(id) on delete cascade,
  occasion text not null check (occasion in ('noel-2026', 'nouvel-an-2027')),
  claimed_by uuid references public.users(id) on delete set null,
  claimed_at timestamptz not null default now(),
  detail jsonb not null default '{}'::jsonb,
  primary key (company_id, occasion)
);
alter table public.gifts enable row level security;
revoke all on public.gifts from anon, authenticated;
