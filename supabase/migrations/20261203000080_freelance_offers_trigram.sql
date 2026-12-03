-- Missions indépendants : recherche 2 fois plus rapide (index trigramme + deux recherches séparées)
create extension if not exists pg_trgm with schema extensions;
create index if not exists opportunities_search_head_trgm on public.opportunities using gin (search_head extensions.gin_trgm_ops) where status = 'PUBLISHED' and visibility = 'PUBLIC';
create or replace function public.freelance_offers(p_terms text[], p_limit integer default 24, p_offset integer default 0, p_include_demo boolean default false, p_all_missions boolean default true)
 returns table(id uuid, title text, summary text, type public.opportunity_type, origin public.opportunity_origin, sector_slug text, city text, department_code text, region text, response_deadline timestamp with time zone, published_at timestamp with time zone, buyer text, is_mission boolean, total_count bigint)
 language plpgsql stable security definer set search_path to ''
as $function$
declare pat text := public.terms_pattern(p_terms, false);
begin
  return query
  with hits as (
    select o.id from public.opportunities o
     where p_all_missions and o.type::text = 'MISSION' and o.status = 'PUBLISHED' and o.visibility = 'PUBLIC'
       and (o.response_deadline is null or o.response_deadline >= now()) and (p_include_demo or not o.is_demo)
    union
    select o.id from public.opportunities o
     where pat is not null and o.status = 'PUBLISHED' and o.visibility = 'PUBLIC' and o.search_head ~ pat
       and (o.response_deadline is null or o.response_deadline >= now()) and (p_include_demo or not o.is_demo)
  )
  select o.id, o.title, o.summary, o.type, o.origin, o.sector_slug, o.city, o.department_code, o.region,
         o.response_deadline, o.published_at, coalesce(c.name, o.external_buyer_name),
         (o.type::text = 'MISSION'), count(*) over ()
    from hits h join public.opportunities o on o.id = h.id
    left join public.companies c on c.id = o.company_id
   order by (o.type::text = 'MISSION') desc, o.published_at desc nulls last
   limit greatest(1, least(coalesce(p_limit, 24), 100)) offset greatest(0, coalesce(p_offset, 0));
end;
$function$;
