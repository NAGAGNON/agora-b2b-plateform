-- Assistant de recherche (IA) : interprétation d'une recherche (fautes corrigées, synonymes du vocabulaire des
-- marchés), gardée en cache pour répondre vite et ne payer qu'une fois par recherche distincte.
create table if not exists public.search_interpretations (
  query_norm text primary key,
  terms text[] not null default '{}',
  understood text,
  created_at timestamptz not null default now()
);
alter table public.search_interpretations enable row level security;
-- Lecture et écriture réservées au serveur (clé de service)
