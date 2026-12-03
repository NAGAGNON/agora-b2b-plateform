-- Partenaires recommandés sur les fiches de candidature (ex. accompagnement marchés publics)
-- Suivi complet : affichage, ouverture, clic sur un service, message envoyé, et statut commercial (commission).
create table if not exists public.partner_events (
  id uuid primary key default gen_random_uuid(),
  partner_company_id uuid not null references public.companies(id) on delete cascade,
  company_id uuid references public.companies(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  event text not null check (event in ('shown','opened','dismissed','later','service_click','message_sent')),
  service text,
  stage text,
  created_at timestamptz not null default now()
);
create index if not exists partner_events_partner_idx on public.partner_events (partner_company_id, created_at desc);
alter table public.partner_events enable row level security;

create table if not exists public.partner_leads (
  id uuid primary key default gen_random_uuid(),
  partner_company_id uuid not null references public.companies(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  service text,
  conversation_id uuid references public.conversations(id) on delete set null,
  status text not null default 'NOUVEAU' check (status in ('NOUVEAU','EN_DISCUSSION','DEVIS','CLIENT','PERDU')),
  amount_eur numeric(12,2),
  commission_rate numeric(5,2) not null default 10,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (partner_company_id, company_id)
);
alter table public.partner_leads enable row level security;
-- Aucune politique : lecture et écriture uniquement côté serveur (clé de service).
