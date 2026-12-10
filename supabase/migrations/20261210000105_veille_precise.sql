-- Veille par e-mail plus précise : département de l'entreprise et critères de ses alertes actives
-- (département, secteur, mots du métier), pour ne plus envoyer d'offres d'autres métiers ou d'autres départements.
drop function if exists public.veille_audience();
create function public.veille_audience()
returns table(user_id uuid, email text, full_name text, frequency text, sectors text[], regions text[], types opportunity_type[], keywords text[],
  company_name text, company_sectors text[], company_region text, consent text,
  company_department text, alert_departments text[], alert_sectors text[], alert_terms text[])
language sql stable security definer set search_path to 'public'
as $function$
  select u.id, lower(u.email), u.full_name,
         coalesce(p.frequency, 'WEEKDAYS'),
         coalesce(p.sectors, '{}'), coalesce(p.regions, '{}'), coalesce(p.types, '{}'), coalesce(p.keywords, '{}'),
         c.name, coalesce(cp.sectors, '{}'), c.region,
         case when p.consent_at is not null then 'veille' else 'actualites' end,
         c.department_code,
         coalesce(al.deps, '{}'), coalesce(al.secs, '{}'), coalesce(al.terms, '{}')
  from public.users u
  join auth.users au on au.id = u.id and au.email_confirmed_at is not null
  left join public.veille_preferences p on p.user_id = u.id
  left join lateral (
    select co.id, co.name, co.region, co.department_code from public.company_members m join public.companies co on co.id = m.company_id
    where m.user_id = u.id and co.is_demo = false order by m.created_at limit 1
  ) c on true
  left join public.company_profiles cp on cp.company_id = c.id
  left join lateral (
    select array_remove(array_agg(distinct d), null) deps,
           array_remove(array_agg(distinct s), null) secs,
           array_remove(array_agg(distinct t), null) terms
    from public.alerts a
    left join lateral unnest(array_prepend(a.department_code, coalesce(a.extra_departments, '{}'))) d on true
    left join lateral unnest(array_prepend(a.sector_slug, coalesce(a.extra_sectors, '{}'))) s on true
    left join lateral unnest(coalesce(a.match_terms, '{}')) t on true
    where a.user_id = u.id and a.is_active
  ) al on true
  where u.status = 'ACTIVE'
    and u.is_demo = false
    and coalesce(p.frequency, 'WEEKDAYS') <> 'NONE'
    and (p.consent_at is not null or (p.user_id is null and u.marketing_consent) or (p.user_id is not null and p.consent_at is null and u.marketing_consent))
    and not exists (select 1 from public.veille_suppressions s where s.email = lower(u.email))
    and not exists (select 1 from public.outreach_suppressions s where s.kind = 'EMAIL' and s.value = lower(u.email) and s.reason in ('BOUNCE', 'COMPLAINT'));
$function$;
revoke all on function public.veille_audience() from public, anon, authenticated;
grant execute on function public.veille_audience() to service_role;
