-- « Le point de la semaine » : bilan du vendredi soir pour chaque membre actif dans la semaine.
-- Un envoi par membre et par semaine ; on garde ce qui a déjà été cité pour ne pas le répéter.
create table if not exists public.weekly_recap_sends (
  user_id uuid not null references public.users(id) on delete cascade,
  week_start date not null,
  mentioned jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, week_start)
);
alter table public.weekly_recap_sends enable row level security;
