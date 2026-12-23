-- Alertes : des offres du métier de la personne, les plus proches d'abord.
-- 1. Une expression trop générale (« assistance technique », « maintenance préventive ») ne ramène plus d'offres d'un
--    autre métier : on mesure chaque jour dans quels métiers chaque expression apparaît vraiment (term_trades).
-- 2. Le résumé garde les 8 meilleures offres (métier, intitulé, département puis région de l'entreprise) au lieu des
--    20 plus récentes, sans celles déjà dans les candidatures de l'entreprise. `total` = nombre d'offres trouvées.
-- Retour arrière : recréer opportunity_matches_alert (migration 20261130000066) et alert_digest_matches
-- (20261130000014), puis supprimer term_fits_trade, refresh_term_trades et term_trades.
create table if not exists public.term_trades (
  term text not null,
  sector_slug text not null,
  n integer not null,
  total integer not null,
  computed_at timestamptz not null default now(),
  primary key (term, sector_slug)
);
alter table public.term_trades enable row level security;
revoke all on public.term_trades from anon, authenticated;

create or replace function public.refresh_term_trades(p_days integer default 45)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  create temp table tmp_term_trades on commit drop as
  with terms as (
    select distinct btrim(m) as term from public.alerts a, unnest(a.match_terms) m
    where a.is_active and btrim(m) like '% %' and length(m) between 5 and 60
  ), o as materialized (
    select o.sector_slug, ' ' || regexp_replace(public.fold_text(o.title || ' ' || coalesce(left(o.summary, 300), '')), '[^a-z0-9#+'' -]+', ' ', 'g') || ' ' as txt
    from public.opportunities o
    where o.published_at > now() - make_interval(days => p_days) and o.sector_slug is not null and not o.is_demo
  ), hits as (
    select terms.term, o.sector_slug, count(*)::integer as n
    from terms join o on position(' ' || terms.term || ' ' in o.txt) > 0
    group by 1, 2
  )
  select h.term, h.sector_slug, h.n, (sum(h.n) over (partition by h.term))::integer as total from hits h;
  delete from public.term_trades where true;
  insert into public.term_trades (term, sector_slug, n, total) select term, sector_slug, n, total from tmp_term_trades;
  get diagnostics v_n = row_count;
  drop table tmp_term_trades;
  return v_n;
end;
$$;
revoke all on function public.refresh_term_trades(integer) from public, anon, authenticated;
grant execute on function public.refresh_term_trades(integer) to service_role;

-- L'expression justifie-t-elle une offre d'un autre métier ? Oui si elle est presque toujours du métier de l'alerte
-- (offre mal classée), ou si elle est courante dans le métier de l'offre. Expression rare ou inconnue : acceptée.
create or replace function public.term_fits_trade(p_term text, p_alert_sector text, p_offer_sector text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when p_term = any (array['assistance technique','remise en etat','pieces detachees','pieces de rechange','marches publics',
      'controle periodique','verifications periodiques','exploitation des installations','solution logicielle']) then false
    else coalesce((
      select max(t.total) < 5
          or coalesce(max(t.n) filter (where t.sector_slug = p_alert_sector), 0) >= 0.8 * max(t.total)
          or coalesce(max(t.n) filter (where t.sector_slug = p_offer_sector), 0) >= 0.15 * max(t.total)
      from public.term_trades t where t.term = p_term), true)
  end;
$$;
revoke all on function public.term_fits_trade(text, text, text) from public, anon, authenticated;
grant execute on function public.term_fits_trade(text, text, text) to service_role;

create or replace function public.opportunity_matches_alert(p_opportunity_id uuid, p_alert_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.opportunities o
    cross join public.alerts a
    left join public.places pl on pl.slug = a.place_slug
    cross join lateral (
      select (a.sector_slug is null and cardinality(a.extra_sectors) = 0)
             or a.sector_slug = o.sector_slug or o.sector_slug = any(a.extra_sectors) as same_trade
    ) t
    where o.id = p_opportunity_id and a.id = p_alert_id
      and o.status = 'PUBLISHED'
      and (o.response_deadline is null or o.response_deadline > now())
      and not o.is_demo
      and (a.include_external or o.origin = 'INTERNAL')
      -- Métiers : celui de l'alerte et les métiers ajoutés (alerte précise) ; les mots de compétence priment
      and (t.same_trade or cardinality(a.match_terms) > 0)
      -- Même métier : tous les mots, descriptif compris. Autre métier : expressions de plusieurs mots seulement,
      -- dans l'intitulé ou le résumé, et seulement si l'expression est propre au métier (term_fits_trade)
      and case
            when cardinality(a.match_terms) = 0 then true
            when t.same_trade then public.terms_match(a.match_terms, o.title, o.summary, o.description)
            when not public.terms_match(coalesce((select array_agg(m) from unnest(a.match_terms) m where btrim(m) like '% %'), '{}'::text[]), o.title, o.summary, null) then false
            else exists (
              select 1 from unnest(a.match_terms) m
              where btrim(m) like '% %'
                and public.term_fits_trade(btrim(m), a.sector_slug, o.sector_slug)
                and public.terms_match(array[m], o.title, o.summary, null))
          end
      and (a.region is null or a.region = o.region)
      -- Département(s), ou toute la région quand l'alerte a été élargie (département trop peu actif)
      and ((a.department_code is null and cardinality(a.extra_departments) = 0)
           or o.department_code = a.department_code or o.department_code = any(a.extra_departments)
           or (a.widen_region is not null and o.region = a.widen_region))
      and (a.type is null or a.type = o.type)
      and (a.company_size is null or o.target_company_size is null or o.target_company_size = a.company_size)
      and (cardinality(a.skills) = 0 or o.skills && a.skills
           or exists (select 1 from unnest(a.skills) sk where o.search_vector @@ plainto_tsquery('french', sk)))
      and (pl.id is null or a.radius_km is null
           or (o.lat is not null and public.distance_km(pl.lat, pl.lng, o.lat, o.lng) <= a.radius_km))
      and (a.keywords is null or trim(a.keywords) = '' or o.search_vector @@ public.search_tsquery(a.keywords))
      -- Alerte précise
      and (a.exclude_keywords is null or trim(a.exclude_keywords) = '' or not (o.search_vector @@ public.search_tsquery(a.exclude_keywords)))
      and (cardinality(a.buyer_terms) = 0
           or exists (select 1 from unnest(a.buyer_terms) b where lower(public.unaccent_simple(coalesce(o.external_buyer_name, ''))) like '%' || lower(public.unaccent_simple(b)) || '%'))
      -- Budget : les offres sans budget publié restent proposées (beaucoup d'avis ne l'indiquent pas)
      and (a.min_budget is null or o.budget_max is null or o.budget_max >= a.min_budget)
      and (a.min_days_left is null or o.response_deadline is null or o.response_deadline >= now() + make_interval(days => a.min_days_left))
      and (cardinality(a.cpv_prefixes) = 0
           or exists (select 1 from unnest(coalesce(o.cpv_codes, '{}')) c, unnest(a.cpv_prefixes) p where c like p || '%'))
  );
$$;

drop function if exists public.alert_digest_matches(uuid, timestamptz);
create function public.alert_digest_matches(p_alert_id uuid, p_since timestamptz)
returns table(id uuid, title text, published_at timestamptz, total bigint)
language sql stable security definer set search_path = '' as $$
  with a as (
    select al.*, coalesce(al.department_code, c.department_code) as dep, coalesce(al.region, c.region) as reg
    from public.alerts al
    left join lateral (
      select co.department_code, co.region from public.company_members m join public.companies co on co.id = m.company_id
      where m.user_id = al.user_id order by (co.department_code is not null) desc limit 1
    ) c on true
    where al.id = p_alert_id
  ), found as (
    select o.id, o.title, o.published_at,
      (case when a.sector_slug is null or o.sector_slug = a.sector_slug or o.sector_slug = any (a.extra_sectors) then 4 else 0 end)
      + (case when cardinality(a.match_terms) > 0 and public.terms_match(a.match_terms, o.title, null, null) then 3 else 0 end)
      + (case when o.department_code = a.dep or o.department_code = any (a.extra_departments) then 4 when o.region = a.reg then 2 else 0 end) as score
    from public.opportunities o cross join a
    where o.status = 'PUBLISHED' and o.published_at > p_since
      and public.opportunity_matches_alert(o.id, p_alert_id)
      and not exists (
        select 1 from public.pipeline_items p join public.company_members m on m.company_id = p.company_id
        where m.user_id = a.user_id and p.opportunity_id = o.id)
  )
  select f.id, f.title, f.published_at, count(*) over () as total
  from found f order by f.score desc, f.published_at desc limit 8;
$$;
revoke all on function public.alert_digest_matches(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.alert_digest_matches(uuid, timestamptz) to service_role;
