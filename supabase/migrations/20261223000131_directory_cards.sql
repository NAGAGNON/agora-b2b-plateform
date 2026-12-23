-- Annuaire : cartes plus riches (première photo, nombre de photos, certifications, année de création, disponibilité),
-- recherche par ville, filtres « avec réalisations / certifiées / disponibles maintenant », et ordre plus juste :
-- fiches les mieux remplies d'abord puis, à remplissage égal, un ordre qui change chaque jour (avant : l'alphabet,
-- donc toujours les mêmes entreprises en tête). Même visibilité qu'avant.

-- Département d'un code postal (identique à la migration 129, reprise ici pour que l'ordre d'application n'importe pas)
create or replace function public.postal_dep(p_postal text)
returns text language sql immutable set search_path to ''
as $$
  select case
    when p_postal is null or p_postal !~ '^\d{5}$' then null
    when left(p_postal, 2) = '97' then left(p_postal, 3)
    when left(p_postal, 2) = '20' then case when left(p_postal, 3) in ('200', '201') then '2A' else '2B' end
    else left(p_postal, 2)
  end
$$;
grant execute on function public.postal_dep(text) to anon, authenticated;
grant execute on function public.unaccent_simple(text) to anon, authenticated;

drop function if exists public.search_companies(text, text, text, public.company_kind, public.company_size, text[], int, int, boolean, text[]);
create or replace function public.search_companies(
  p_q text default null,
  p_sector text default null,
  p_department text default null,
  p_kind public.company_kind default null,
  p_size public.company_size default null,
  p_skills text[] default null,
  p_limit int default 12,
  p_offset int default 0,
  p_include_demo boolean default true,
  p_sectors text[] default null,
  p_city text default null,
  p_with_photos boolean default false,
  p_certified boolean default false,
  p_available boolean default false
) returns table (
  id uuid, slug text, name text, kind public.company_kind, size public.company_size, city text,
  department_code text, logo_path text, tagline text, sectors text[], skills text[], verified boolean,
  is_demo boolean, total_count bigint, photo_path text, photos_count int, certifications text[], founded_year int, available boolean
) language sql stable security invoker set search_path = '' as $$
  select c.id, c.slug, c.name, c.kind, c.size, c.city, coalesce(c.department_code, public.postal_dep(c.postal_code)), c.logo_path, p.tagline, p.sectors,
    p.skills, c.verified_at is not null, c.is_demo, count(*) over (),
    ph.first_path, coalesce(ph.n, 0)::int, p.certifications, p.founded_year, av.ok
  from public.companies c
  join public.company_profiles p on p.company_id = c.id
  left join lateral (
    select count(*) as n, (array_agg(f.storage_path order by f.position, f.created_at))[1] as first_path
      from public.company_photos f where f.company_id = c.id) ph on true
  left join lateral (
    select exists (select 1 from public.service_offers s where s.company_id = c.id and s.status = 'PUBLISHED' and s.expires_at > now()) as ok) av on true
  where c.status = 'ACTIVE' and p.is_public
    and (p_include_demo or not c.is_demo)
    and (coalesce(trim(p_q), '') = '' or p.search_vector @@ websearch_to_tsquery('french', p_q)
         or c.name ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%')
    and (p_sector is null or p_sector = any (p.sectors))
    and (p_sectors is null or cardinality(p_sectors) = 0 or p.sectors && p_sectors)
    and (p_department is null or coalesce(c.department_code, public.postal_dep(c.postal_code)) = p_department)
    and (coalesce(trim(p_city), '') = ''
         or lower(public.unaccent_simple(replace(coalesce(c.city, ''), '-', ' '))) like '%' || lower(public.unaccent_simple(replace(replace(replace(trim(p_city), '%', ''), '_', ''), '-', ' '))) || '%')
    and (p_kind is null or c.kind = p_kind or c.kind = 'BOTH')
    and (p_size is null or c.size = p_size)
    and (p_skills is null or cardinality(p_skills) = 0 or p.skills && p_skills)
    and (not coalesce(p_with_photos, false) or ph.n > 0)
    and (not coalesce(p_certified, false) or cardinality(p.certifications) > 0)
    and (not coalesce(p_available, false) or av.ok)
  order by
    ((c.verified_at is not null)::int * 4 + (ph.n > 0)::int * 3 + (c.logo_path is not null)::int * 2
      + (length(coalesce(p.description, '')) > 80)::int * 2 + (p.tagline is not null)::int + (cardinality(p.certifications) > 0)::int) desc,
    c.is_demo asc,
    md5(c.id::text || current_date::text)
  limit least(greatest(coalesce(p_limit, 12), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;
grant execute on function public.search_companies(text, text, text, public.company_kind, public.company_size, text[], int, int, boolean, text[], text, boolean, boolean, boolean) to anon, authenticated;
