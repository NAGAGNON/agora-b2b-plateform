-- Assistant LinkPro : une fiche interne distincte de l'équipe (conversation séparée), sans membre :
-- les messages des clients ne déclenchent donc aucun e-mail vers l'équipe ; l'assistant répond côté serveur.
insert into public.companies (id, name, slug, kind, status, is_internal, is_demo, logo_path, verified_at, verification_note)
values ('a55157a0-0000-4000-8000-000000000001', 'Assistant LinkPro', 'assistant-linkpro', 'BOTH', 'ACTIVE', true, true,
        'brand:logo-mark.png', now(), 'Assistant de LinkProB2B (réponses automatiques, relais vers l''équipe)')
on conflict (id) do nothing;

-- Journal de l'assistant : sert aux limites (anti-boucle, une relance par semaine au plus) et au suivi.
create table if not exists public.assistant_log (
  id bigint generated always as identity primary key,
  user_id uuid references public.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete cascade,
  kind text not null check (kind in ('nudge', 'reply', 'escalate', 'phone', 'skip')),
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists assistant_log_user_idx on public.assistant_log (user_id, created_at desc);
create index if not exists assistant_log_conv_idx on public.assistant_log (conversation_id, created_at desc);
alter table public.assistant_log enable row level security;
