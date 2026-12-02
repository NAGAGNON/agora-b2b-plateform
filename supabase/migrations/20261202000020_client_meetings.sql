-- Rendez-vous visio (Teams, Google Meet, téléphone) fixés par l'administration avec un client.
create table if not exists public.client_meetings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete set null,
  email text not null,
  name text,
  starts_at timestamptz not null,
  duration_min int not null default 30 check (duration_min between 5 and 240),
  kind text not null check (kind in ('TEAMS','GOOGLE_MEET','TELEPHONE')),
  link text,
  topic text not null,
  message text,
  status text not null default 'SENT' check (status in ('SENT','FAILED','CANCELLED')),
  error text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists client_meetings_starts on public.client_meetings (starts_at desc);
alter table public.client_meetings enable row level security;
-- Aucun accès direct : lecture et écriture par le compte de service (administration) uniquement.
