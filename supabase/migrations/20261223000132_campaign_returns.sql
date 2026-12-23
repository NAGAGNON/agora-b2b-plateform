-- Retours des campagnes (réponse par e-mail, question, demande de mise en relation, message) : chaque retour devient
-- une tâche pour le client (fenêtre à la connexion, encart « à faire », rappels par e-mail) jusqu'à ce qu'il
-- indique la suite donnée. Réutilise le carnet des contacts reçus (company_contacts).
-- Retour arrière : supprimer les colonnes ajoutées (aucune donnée existante n'est modifiée).
alter table public.company_contacts
  add column if not exists kind text not null default 'INTRO',
  add column if not exists activity text,
  add column if not exists city text,
  add column if not exists seen_at timestamptz,
  add column if not exists handled_at timestamptz,
  add column if not exists outcome text,
  add column if not exists snoozed_until timestamptz,
  add column if not exists remind_at timestamptz,
  add column if not exists reminders smallint not null default 0;
alter table public.company_contacts drop constraint if exists company_contacts_kind_check;
alter table public.company_contacts add constraint company_contacts_kind_check check (kind in ('INTRO', 'MESSAGE', 'REPLY', 'QUESTION'));
alter table public.company_contacts drop constraint if exists company_contacts_outcome_check;
alter table public.company_contacts add constraint company_contacts_outcome_check check (outcome is null or outcome in ('TALKED', 'NOT_RELEVANT'));
create index if not exists company_contacts_open_idx on public.company_contacts (company_id, created_at desc) where handled_at is null;
create index if not exists company_contacts_remind_idx on public.company_contacts (remind_at) where handled_at is null and remind_at is not null;
