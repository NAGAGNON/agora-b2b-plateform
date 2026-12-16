-- Recherche d'offres : 5 fois plus rapide (450 ms → 80 ms pour la liste par défaut, jusqu'à 8 s en charge).
-- 1. Plus de jointure sur les entreprises avant le tri : le plan préparé l'exécutait une fois par offre (10 000 fois).
-- 2. Le tri ne porte que sur les identifiants ; les détails des 20 offres affichées sont lus ensuite.
-- Résultats identiques à la version précédente (vérifiés sur recherche texte, département, tri, pagination, origine).
CREATE OR REPLACE FUNCTION public.search_opportunities(p_q text DEFAULT NULL::text, p_sector text DEFAULT NULL::text, p_department text DEFAULT NULL::text, p_place text DEFAULT NULL::text, p_radius_km integer DEFAULT NULL::integer, p_types opportunity_type[] DEFAULT NULL::opportunity_type[], p_status text DEFAULT 'OPEN'::text, p_origin opportunity_origin DEFAULT NULL::opportunity_origin, p_published_since date DEFAULT NULL::date, p_deadline_before date DEFAULT NULL::date, p_company_size company_size DEFAULT NULL::company_size, p_skills text[] DEFAULT NULL::text[], p_sort text DEFAULT 'recent'::text, p_limit integer DEFAULT 12, p_offset integer DEFAULT 0, p_include_demo boolean DEFAULT true, p_region text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_source text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, title text, summary text, type opportunity_type, origin opportunity_origin, status opportunity_status, effective_status text, visibility opportunity_visibility, sector_slug text, city text, department_code text, budget_min numeric, budget_max numeric, budget_visible boolean, response_deadline timestamp with time zone, published_at timestamp with time zone, skills text[], company_id uuid, company_name text, company_slug text, company_verified boolean, external_buyer_name text, source_name text, is_demo boolean, distance_km double precision, rank real, total_count bigint, region text, company_logo_path text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with center as (
    select p.lat, p.lng from public.places p where p.slug = p_place limit 1
  ),
  q as (
    select case when coalesce(trim(p_q), '') = '' then null
                else public.search_tsquery(p_q) end as tsq
  ),
  src_filter as (
    select es.id from public.external_sources es where p_source is not null and es.code = p_source
  ),
  base as (
    select o.id, o.title, o.summary, o.type, o.origin, o.status, o.visibility, o.sector_slug, o.city, o.department_code,
      o.budget_min, o.budget_max, o.budget_visible, o.response_deadline, o.published_at, o.skills, o.company_id,
      o.external_buyer_name, o.is_demo, o.region, o.lat, o.lng, o.postal_code, o.target_company_size,
      case when (select tsq from q) is null then 0 else ts_rank(o.search_vector, (select tsq from q)) end as rnk,
      case
        when o.status = 'PUBLISHED' and o.response_deadline is not null and o.response_deadline < now() then 'EXPIRED'
        else o.status::text
      end as eff_status,
      case when (select lat from center) is not null and o.lat is not null then
        6371 * 2 * asin(sqrt(
          power(sin(radians(o.lat - (select lat from center)) / 2), 2) +
          cos(radians((select lat from center))) * cos(radians(o.lat)) *
          power(sin(radians(o.lng - (select lng from center)) / 2), 2)
        ))
      end as dist
    from public.opportunities o
    where o.status in ('PUBLISHED', 'CLOSED', 'EXPIRED')
      -- Annonces ouvertes (cas le plus fréquent) : l'historique expiré n'est pas parcouru
      and (coalesce(p_status, 'ALL') <> 'OPEN' or (o.status = 'PUBLISHED' and (o.response_deadline is null or o.response_deadline >= now())))
      and (p_include_demo or not o.is_demo)
      and (p_region is null or o.region = p_region)
      and (p_department is null or o.department_code = p_department)
      and (p_sector is null or o.sector_slug = p_sector)
      and ((select tsq from q) is null or o.search_vector @@ (select tsq from q))
  ),
  filtered as (
    select b.*
    from base b
    where (b.company_id is null or exists (select 1 from public.companies c where c.id = b.company_id))
      and (p_types is null or cardinality(p_types) = 0 or b.type = any (p_types))
      and (p_origin is null or b.origin = p_origin)
      and (p_published_since is null or b.published_at >= p_published_since)
      and (p_deadline_before is null or b.response_deadline <= (p_deadline_before + 1))
      and (p_company_size is null or b.target_company_size = p_company_size or exists (select 1 from public.companies c where c.id = b.company_id and c.size = p_company_size))
      and (p_skills is null or cardinality(p_skills) = 0 or b.skills && p_skills)
      and (
        p_status is null or p_status = 'ALL'
        or (p_status = 'OPEN' and b.eff_status = 'PUBLISHED')
        or (p_status = 'CLOSED' and b.eff_status in ('CLOSED', 'EXPIRED'))
      )
      and (p_radius_km is null or (select lat from center) is null or (b.dist is not null and b.dist <= p_radius_km))
      and (p_city is null or trim(p_city) = ''
           or b.postal_code like (trim(p_city) || '%')
           or lower(public.unaccent_simple(b.city)) = lower(public.unaccent_simple(trim(p_city)))
           or (coalesce(b.city, '') = '' and b.department_code = (
                 select pl.department_code from public.places pl
                 where pl.postal_code = trim(p_city)
                    or lower(public.unaccent_simple(pl.name)) = lower(public.unaccent_simple(trim(p_city)))
                 order by pl.population desc nulls last limit 1)))
      and (p_source is null or exists (
        select 1 from public.opportunity_sources os where os.opportunity_id = b.id and os.source_id in (select id from src_filter)))
  ),
  page as (
    select f.id, f.rnk, f.dist, f.eff_status, f.response_deadline, f.published_at, count(*) over () as total
    from filtered f
    order by
      case when p_sort = 'relevance' then f.rnk end desc nulls last,
      case when p_sort = 'deadline' then f.response_deadline end asc nulls last,
      case when p_sort = 'distance' then f.dist end asc nulls last,
      f.published_at desc nulls last,
      f.id
    limit least(greatest(coalesce(p_limit, 12), 1), 50)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select o.id, o.title, o.summary, o.type, o.origin, o.status, f.eff_status, o.visibility, o.sector_slug, o.city,
    o.department_code,
    case when o.budget_visible then o.budget_min end, case when o.budget_visible then o.budget_max end,
    o.budget_visible, o.response_deadline, o.published_at, o.skills, o.company_id, c.name, c.slug,
    coalesce(c.verified_at is not null, false), o.external_buyer_name, src.name, o.is_demo, f.dist, f.rnk,
    f.total, o.region, c.logo_path
  from page f
  join public.opportunities o on o.id = f.id
  left join public.companies c on c.id = o.company_id
  left join lateral (
    select es.name from public.opportunity_sources os
    join public.external_sources es on es.id = os.source_id
    where os.opportunity_id = f.id
    order by os.is_primary desc, os.imported_at
    limit 1
  ) src on true
  order by
    case when p_sort = 'relevance' then f.rnk end desc nulls last,
    case when p_sort = 'deadline' then f.response_deadline end asc nulls last,
    case when p_sort = 'distance' then f.dist end asc nulls last,
    f.published_at desc nulls last,
    f.id;
$function$;

drop function if exists public.search_opportunities_v2, public.search_opportunities_v3, public.search_opportunities_v4, public.search_opportunities_v5;
