-- LinkedIn assisté : file de tâches LinkedIn d'une campagne de visibilité.
-- LinkedIn interdit les envois automatiques : LinkProB2B prépare (entreprise, recherche, message),
-- le client envoie lui-même depuis son compte puis coche ce qu'il a fait. Rien n'est envoyé par nous.
create table if not exists public.linkedin_steps (
  id uuid primary key default gen_random_uuid(),
  boost_id uuid not null references public.visibility_boosts (id) on delete cascade,
  recipient_id uuid not null references public.outreach_recipients (id) on delete cascade,
  -- VISIT : profil à visiter (lendemain de l'e-mail) ; INVITE : invitation à envoyer ; WAITING : invitation envoyée, en attente d'acceptation ;
  -- MESSAGE : invitation acceptée, message à envoyer ; FOLLOWUP : relance à envoyer ;
  -- REPLIED : a répondu ; DONE : séquence terminée sans réponse ; SKIPPED : écartée par le client
  stage text not null default 'VISIT' check (stage in ('VISIT', 'INVITE', 'WAITING', 'MESSAGE', 'FOLLOWUP', 'REPLIED', 'DONE', 'SKIPPED')),
  due_at timestamptz not null default now(),
  profile_url text check (profile_url is null or profile_url ~ '^https://([a-z]{2,3}\.)?linkedin\.com/'),
  invited_at timestamptz,
  accepted_at timestamptz,
  messaged_at timestamptz,
  followed_up_at timestamptz,
  replied_at timestamptz,
  updated_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (boost_id, recipient_id)
);
create index if not exists linkedin_steps_boost_due on public.linkedin_steps (boost_id, due_at);
-- Lecture et écriture uniquement côté serveur (droits de l'entreprise vérifiés par l'action)
alter table public.linkedin_steps enable row level security;
revoke all on public.linkedin_steps from anon, authenticated;
