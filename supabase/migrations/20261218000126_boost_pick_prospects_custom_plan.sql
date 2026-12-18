-- boost_pick_prospects : plpgsql + EXECUTE pour un plan calculé à chaque appel
-- (le plan générique de la fonction SQL prenait ~11 s et faisait expirer l'envoi des campagnes).
create or replace function public.boost_pick_prospects(p_boost_id uuid, p_limit integer, p_min_days integer default 90, p_widen integer default 0)
returns table(id uuid, email text)
language plpgsql stable security definer set search_path to ''
as $fn$
begin
  return query execute $q$
  with b as materialized (
    select v.id, v.objective, c.region as home, public.dep_code(c.postal_code) as dep,
           coalesce((select pr.sectors from public.company_profiles pr where pr.company_id = c.id), '{}') as own,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'sectors', '[]'))) as sectors,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'nafs', '[]'))) as nafs,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'departments', '[]'))) as deps,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'regions', '[]'))) as regions,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'sizes', '[]'))) as sizes
      from public.visibility_boosts v join public.companies c on c.id = v.company_id where v.id = $1),
  bz as materialized (select b.*, cardinality(b.deps) + cardinality(b.regions) > 0 as zoned from b)
  select p.id, lower(p.email)
    from bz b cross join public.outreach_prospects p
   where p.status = 'ACTIVE' and coalesce(p.email, '') <> '' and p.linkprob2b_company_id is null
     and (cardinality(b.sectors) = 0 or p.sectors && b.sectors or p.naf_code like any(b.nafs))
     and not (b.objective = 'CLIENTS' and cardinality(b.sectors) = 0 and coalesce(p.sectors, '{}') && b.own)
     and (case
            when b.zoned then public.dep_code(p.postal_code) = any(b.deps) or p.region = any(b.regions)
            when $4 = 0 then b.dep <> '' and public.dep_code(p.postal_code) = b.dep
            when $4 = 1 then (b.home is not null and p.region = b.home) or (b.home is null and public.dep_code(p.postal_code) = b.dep)
            else true
          end)
     and (cardinality(b.sizes) = 0
          or public.prospect_size(p.size_range, p.is_individual_entrepreneur) is null
          or public.prospect_size(p.size_range, p.is_individual_entrepreneur) = any(b.sizes))
     and (p.last_contacted_at is null or p.last_contacted_at < now() - make_interval(days => $3))
     and not exists (select 1 from public.outreach_suppressions s where s.kind = 'EMAIL' and s.value = lower(p.email))
     and not exists (select 1 from public.outreach_suppressions s where s.kind = 'DOMAIN' and s.value = lower(split_part(p.email, '@', 2)))
     and (p.siren is null or not exists (select 1 from public.outreach_suppressions s where s.kind = 'SIREN' and s.value = p.siren))
     and not exists (select 1 from public.boost_presentations x where x.boost_id = b.id and x.prospect_id = p.id)
     and not exists (select 1 from public.outreach_recipients r where r.prospect_id = p.id and r.status in ('PENDING', 'QUEUED', 'SENDING'))
   order by coalesce(p.naf_code like any(b.nafs), false) desc,
            (coalesce(p.public_awards_count, 0) > 0) desc,
            (public.dep_code(p.postal_code) = b.dep) desc, (p.region is not distinct from b.home) desc,
            (p.icebreaker is not null) desc, p.last_contacted_at nulls first
   limit greatest(0, least($2, 500))
  $q$ using p_boost_id, p_limit, p_min_days, p_widen;
end;
$fn$;
