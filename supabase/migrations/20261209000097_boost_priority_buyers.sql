-- Ciblage « raison concrète » : chaque campagne a une liste d'acheteurs prioritaires (codes NAF, préfixes
-- acceptés avec %, ex. '68.32A' syndics, '41.%' construction). Ils passent avant le reste du secteur.
-- La recherche des adresses e-mail commence aussi par eux (boost_enrich_targets).
alter table public.outreach_prospects add column if not exists naf_code text;
create or replace function public.boost_pick_prospects(p_boost_id uuid, p_limit integer, p_min_days integer default 90, p_widen integer default 0)
 returns table(id uuid, email text)
 language sql stable security definer set search_path to ''
as $function$
  with b as (
    select v.targeting as t, v.id, v.objective, c.region as home, public.dep_code(c.postal_code) as dep,
           coalesce((select pr.sectors from public.company_profiles pr where pr.company_id = c.id), '{}') as own,
           jsonb_array_length(coalesce(v.targeting -> 'departments', '[]')) + jsonb_array_length(coalesce(v.targeting -> 'regions', '[]')) > 0 as zoned
      from public.visibility_boosts v join public.companies c on c.id = v.company_id where v.id = p_boost_id)
  select p.id, lower(p.email)
    from b, public.outreach_prospects p
   where p.status = 'ACTIVE' and coalesce(p.email, '') <> '' and p.linkprob2b_company_id is null
     and (jsonb_array_length(coalesce(b.t -> 'sectors', '[]')) = 0
          or p.sectors && array(select jsonb_array_elements_text(b.t -> 'sectors'))
          or p.naf_code like any(array(select jsonb_array_elements_text(coalesce(b.t -> 'nafs', '[]')))))
     and not (b.objective = 'CLIENTS' and jsonb_array_length(coalesce(b.t -> 'sectors', '[]')) = 0 and coalesce(p.sectors, '{}') && b.own)
     and (case
            when b.zoned then
              public.dep_code(p.postal_code) = any(array(select jsonb_array_elements_text(coalesce(b.t -> 'departments', '[]'))))
              or p.region = any(array(select jsonb_array_elements_text(coalesce(b.t -> 'regions', '[]'))))
            when p_widen = 0 then b.dep <> '' and public.dep_code(p.postal_code) = b.dep
            when p_widen = 1 then (b.home is not null and p.region = b.home) or (b.home is null and public.dep_code(p.postal_code) = b.dep)
            else true
          end)
     and (jsonb_array_length(coalesce(b.t -> 'sizes', '[]')) = 0
          or public.prospect_size(p.size_range, p.is_individual_entrepreneur) is null
          or public.prospect_size(p.size_range, p.is_individual_entrepreneur) = any(array(select jsonb_array_elements_text(b.t -> 'sizes'))))
     and (p.last_contacted_at is null or p.last_contacted_at < now() - make_interval(days => p_min_days))
     and not exists (select 1 from public.outreach_suppressions s
                      where (s.kind = 'EMAIL' and s.value = lower(p.email)) or (s.kind = 'DOMAIN' and s.value = lower(split_part(p.email, '@', 2)))
                         or (s.kind = 'SIREN' and s.value = p.siren))
     and not exists (select 1 from public.boost_presentations x where x.boost_id = b.id and x.prospect_id = p.id)
     and not exists (select 1 from public.outreach_recipients r where r.prospect_id = p.id and r.status in ('PENDING', 'QUEUED', 'SENDING'))
   order by coalesce(p.naf_code like any(array(select jsonb_array_elements_text(coalesce(b.t -> 'nafs', '[]')))), false) desc,
            (public.dep_code(p.postal_code) = b.dep) desc, (p.region is not distinct from b.home) desc,
            (coalesce(p.public_awards_count, 0) > 0) desc, (p.icebreaker is not null) desc, p.last_contacted_at nulls first
   limit greatest(0, least(p_limit, 500));
$function$;
revoke all on function public.boost_pick_prospects(uuid, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.boost_pick_prospects(uuid, integer, integer, integer) to service_role;

-- Acheteurs prioritaires des campagnes actives, sans adresse e-mail encore, dans la zone de la campagne
create or replace function public.boost_enrich_targets(p_limit integer)
 returns table(id uuid)
 language sql stable security definer set search_path to ''
as $function$
  select p.id
    from public.visibility_boosts v
    join public.outreach_campaigns oc on oc.boost_id = v.id and oc.status in ('VALIDATED', 'SENDING')
    join public.companies c on c.id = v.company_id
    join public.outreach_prospects p
      on p.status = 'ACTIVE' and p.email is null and p.linkprob2b_company_id is null
     and p.naf_code like any(array(select jsonb_array_elements_text(coalesce(v.targeting -> 'nafs', '[]'))))
     and (case when jsonb_array_length(coalesce(v.targeting -> 'departments', '[]')) + jsonb_array_length(coalesce(v.targeting -> 'regions', '[]')) > 0
               then public.dep_code(p.postal_code) = any(array(select jsonb_array_elements_text(coalesce(v.targeting -> 'departments', '[]'))))
                    or p.region = any(array(select jsonb_array_elements_text(coalesce(v.targeting -> 'regions', '[]'))))
               else public.dep_code(p.postal_code) = public.dep_code(c.postal_code) end)
   where jsonb_array_length(coalesce(v.targeting -> 'nafs', '[]')) > 0
   group by p.id
   order by min(case when p.is_individual_entrepreneur then 1 else 0 end)
   limit greatest(0, least(p_limit, 2000));
$function$;
revoke all on function public.boost_enrich_targets(integer) from public, anon, authenticated;
grant execute on function public.boost_enrich_targets(integer) to service_role;
