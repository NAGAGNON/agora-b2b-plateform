-- Suivi du questionnaire guidé « Je postule » : chaque étape vue et chaque réponse, pour voir où les gens s'arrêtent.
-- Aucune donnée saisie (pas de texte de note) : seulement l'étape, sa position et l'action.
create table if not exists public.guided_progress (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  pos smallint not null,
  total smallint not null,
  label text not null,
  action text not null check (action in ('view','yes','no','later','away','deposited','withdraw')),
  created_at timestamptz not null default now()
);
create index if not exists guided_progress_opp_idx on public.guided_progress (company_id, opportunity_id, created_at desc);
create index if not exists guided_progress_created_idx on public.guided_progress (created_at desc);
alter table public.guided_progress enable row level security;
-- Écriture et lecture uniquement par le serveur (clé d'administration) : aucune politique pour les utilisateurs
