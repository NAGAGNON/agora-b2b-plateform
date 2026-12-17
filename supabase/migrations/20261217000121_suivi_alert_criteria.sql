-- Suivi des inscrits (« Voici ce que vous avez manqué ») : mêmes critères d'alerte que la veille quotidienne
-- (département, secteur, mots du métier). Avant, un inscrit sans fiche entreprise recevait une sélection générale.
drop function if exists public.suivi_audience();
create function public.suivi_audience()
returns table (
  user_id uuid, email text, full_name text, created_at timestamptz, last_seen_at timestamptz,
  frequency text, sectors text[], regions text[], types public.opportunity_type[], keywords text[],
  company_name text, company_sectors text[], company_region text,
  has_company boolean, has_logo boolean, profile_complete boolean, has_alert boolean, veille_on boolean,
  has_need boolean,
  company_department text, company_department_name text,
  alert_departments text[], alert_sectors text[], alert_terms text[]
)
language sql
stable
security definer
set search_path = public
as $$
  select u.id, lower(u.email), u.full_name, u.created_at, u.last_seen_at,
         coalesce(p.frequency, 'TWICE_WEEKLY'),
         coalesce(p.sectors, '{}'), coalesce(p.regions, '{}'), coalesce(p.types, '{}'), coalesce(p.keywords, '{}'),
         c.name, coalesce(cp.sectors, '{}'), c.region,
         c.id is not null,
         c.logo_path is not null,
         (cp.description is not null and cardinality(coalesce(cp.sectors, '{}')) > 0),
         exists (select 1 from public.alerts a where a.user_id = u.id and a.is_active),
         (p.consent_at is not null or u.marketing_consent),
         exists (select 1 from public.opportunities o where o.company_id = c.id and o.origin = 'INTERNAL'),
         c.department_code, d.name,
         coalesce(al.deps, '{}'), coalesce(al.secs, '{}'), coalesce(al.terms, '{}')
  from public.users u
  join auth.users au on au.id = u.id and au.email_confirmed_at is not null
  left join public.veille_preferences p on p.user_id = u.id
  left join lateral (
    select co.id, co.name, co.region, co.logo_path, co.department_code from public.company_members m join public.companies co on co.id = m.company_id
    where m.user_id = u.id and co.is_demo = false order by m.created_at limit 1
  ) c on true
  left join public.company_profiles cp on cp.company_id = c.id
  left join public.departments d on d.code = c.department_code
  left join lateral (
    select array_remove(array_agg(distinct dd), null) deps,
           array_remove(array_agg(distinct s), null) secs,
           array_remove(array_agg(distinct t), null) terms
    from public.alerts a
    left join lateral unnest(array_prepend(a.department_code, coalesce(a.extra_departments, '{}'))) dd on true
    left join lateral unnest(array_prepend(a.sector_slug, coalesce(a.extra_sectors, '{}'))) s on true
    left join lateral unnest(coalesce(a.match_terms, '{}')) t on true
    where a.user_id = u.id and a.is_active
  ) al on true
  where u.status = 'ACTIVE'
    and u.is_demo = false
    and coalesce(p.frequency, 'TWICE_WEEKLY') <> 'NONE'
    and not exists (select 1 from public.veille_suppressions s where s.email = lower(u.email))
    and not exists (select 1 from public.outreach_suppressions s where s.kind = 'EMAIL' and s.value = lower(u.email) and s.reason in ('BOUNCE', 'COMPLAINT'));
$$;
revoke execute on function public.suivi_audience() from public, anon, authenticated;
grant execute on function public.suivi_audience() to service_role;
