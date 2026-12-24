-- Alertes « toute la France » : une entreprise de métropole ne reçoit plus les offres d'outre-mer (exemple du 24/12 :
-- deux offres de La Réunion pour une entreprise d'Alsace). Une alerte réglée sur un département d'outre-mer ne change pas.
-- Retour arrière : recréer alert_digest_matches de la migration 20261223000133.
create or replace function public.alert_digest_matches(p_alert_id uuid, p_since timestamptz)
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
      -- Alerte « toute la France » d'une entreprise de métropole : pas les départements d'outre-mer
      and not (a.department_code is null and a.region is null and a.dep is not null and a.dep !~ '^9[78]' and coalesce(o.department_code, '') ~ '^9[78]')
      and not exists (
        select 1 from public.pipeline_items p join public.company_members m on m.company_id = p.company_id
        where m.user_id = a.user_id and p.opportunity_id = o.id)
  )
  select f.id, f.title, f.published_at, count(*) over () as total
  from found f order by f.score desc, f.published_at desc limit 8;
$$;
revoke all on function public.alert_digest_matches(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.alert_digest_matches(uuid, timestamptz) to service_role;
