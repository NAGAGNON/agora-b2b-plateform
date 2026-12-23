-- Ce que demande l'acheteur, lu dans l'avis officiel (description, lots, durée, montant, critères) : affiché
-- sur la page publique de l'offre. Uniquement ce que l'acheteur a écrit, coordonnées et liens retirés.
create table if not exists public.opportunity_facts (
  opportunity_id uuid primary key references public.opportunities(id) on delete cascade,
  facts jsonb,
  checked_at timestamptz not null default now()
);
comment on table public.opportunity_facts is 'Éléments de l''avis officiel (src/lib/notice-facts.ts) ; facts null : avis lu, rien d''exploitable';
alter table public.opportunity_facts enable row level security;
revoke all on public.opportunity_facts from anon, authenticated;

-- Offres ouvertes dont l'avis n'a pas encore été lu, les plus récentes d'abord
create or replace function public.opportunities_without_facts(p_limit int default 100, p_source text default 'boamp')
returns table (opportunity_id uuid, original_url text)
language sql stable security definer set search_path to 'public'
as $$
  select o.id, s.original_url
    from opportunities o
    cross join lateral (
      select x.original_url from opportunity_sources x
       where x.opportunity_id = o.id
         and case when p_source = 'boamp' then x.original_url like '%boamp.fr/%' else x.original_url like '%ted.europa.eu/%' end
       limit 1) s
   where o.status = 'PUBLISHED' and o.origin = 'EXTERNAL'
     and not exists (select 1 from opportunity_facts f where f.opportunity_id = o.id)
     -- avis européen lu seulement s'il n'y a pas d'avis BOAMP (plus complet)
     and (p_source = 'boamp' or not exists (select 1 from opportunity_sources b where b.opportunity_id = o.id and b.original_url like '%boamp.fr/%'))
   order by o.published_at desc nulls last
   limit least(greatest(p_limit, 1), 100)
$$;
revoke all on function public.opportunities_without_facts(int, text) from public, anon, authenticated;
grant execute on function public.opportunities_without_facts(int, text) to service_role;
