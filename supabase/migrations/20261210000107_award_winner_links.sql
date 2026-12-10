-- Entreprises qui ont remporté des marchés publics (avis d'attribution) reliées à leur fiche SIRENE de la base
-- de prospection, pour retrouver leur adresse e-mail publique (page Sous-traitance : « Proposer mes services »).
create table if not exists public.award_winner_links (
  winner_key text primary key,
  department_code text,
  prospect_id uuid references public.outreach_prospects(id) on delete set null,
  status text not null default 'FOUND', -- FOUND | NOT_FOUND | ERROR
  checked_at timestamptz not null default now()
);
create index if not exists award_winner_links_prospect_idx on public.award_winner_links (prospect_id);
alter table public.award_winner_links enable row level security;
revoke all on public.award_winner_links from anon, authenticated;

-- Titulaires récents (12 mois) des départements où LinkPro a des membres, pas encore recherchés
create or replace function public.award_winners_to_resolve(p_limit int)
returns table(winner_key text, name text, department_code text, wins bigint)
language sql stable security definer set search_path = '' as $$
  select x.k, min(x.n), a.department_code, count(*)
  from public.awards a, unnest(a.winner_keys, a.winners) as x(k, n)
  where a.published_on > current_date - 365
    and a.department_code in (select distinct c.department_code from public.companies c where c.department_code is not null)
    and x.k is not null and x.n is not null
    and not exists (select 1 from public.award_winner_links l where l.winner_key = x.k and (l.status <> 'ERROR' or l.checked_at > now() - interval '3 days'))
    and not exists (select 1 from public.award_optouts o where o.winner_key = x.k)
  group by x.k, a.department_code
  order by count(*) desc
  limit p_limit;
$$;
revoke all on function public.award_winners_to_resolve(int) from public, anon, authenticated;

-- Téléphone professionnel publié sur le site de l'entreprise (bouton « Appeler » de la page Sous-traitance)
alter table public.outreach_prospects add column if not exists phone text;
