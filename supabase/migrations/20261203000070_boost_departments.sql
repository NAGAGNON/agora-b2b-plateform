-- Campagnes de visibilité : ciblage par département (code postal) et priorité au département de l'entreprise présentée.
-- Objectif « clients » : on n'envoie pas la présentation aux entreprises du même métier (des concurrents, pas des clients).
create or replace function public.boost_pick_prospects(p_boost_id uuid, p_limit integer, p_min_days integer default 7)
returns table(id uuid, email text)
language sql stable security definer set search_path to ''
as $function$
  with b as (
    select v.targeting as t, v.id, v.objective, c.region as home, left(coalesce(c.postal_code, ''), 2) as dep,
           coalesce((select pr.sectors from public.company_profiles pr where pr.company_id = c.id), '{}') as own
      from public.visibility_boosts v join public.companies c on c.id = v.company_id where v.id = p_boost_id)
  select p.id, lower(p.email)
    from b, public.outreach_prospects p
   where p.status = 'ACTIVE' and coalesce(p.email, '') <> '' and p.linkprob2b_company_id is null
     and (jsonb_array_length(coalesce(b.t -> 'sectors', '[]')) = 0
          or p.sectors && array(select jsonb_array_elements_text(b.t -> 'sectors'))
          or p.naf_code = any(array(select jsonb_array_elements_text(coalesce(b.t -> 'nafs', '[]')))))
     and not (b.objective = 'CLIENTS' and jsonb_array_length(coalesce(b.t -> 'sectors', '[]')) = 0 and coalesce(p.sectors, '{}') && b.own)
     and (jsonb_array_length(coalesce(b.t -> 'regions', '[]')) = 0 or p.region = any(array(select jsonb_array_elements_text(b.t -> 'regions'))))
     and (jsonb_array_length(coalesce(b.t -> 'departments', '[]')) = 0 or left(coalesce(p.postal_code, ''), 2) = any(array(select jsonb_array_elements_text(b.t -> 'departments'))))
     and (jsonb_array_length(coalesce(b.t -> 'sizes', '[]')) = 0
          or public.prospect_size(p.size_range, p.is_individual_entrepreneur) = any(array(select jsonb_array_elements_text(b.t -> 'sizes'))))
     and (p.last_contacted_at is null or p.last_contacted_at < now() - make_interval(days => p_min_days))
     and not exists (select 1 from public.outreach_suppressions s
                      where (s.kind = 'EMAIL' and s.value = lower(p.email)) or (s.kind = 'DOMAIN' and s.value = lower(split_part(p.email, '@', 2)))
                         or (s.kind = 'SIREN' and s.value = p.siren))
     and not exists (select 1 from public.boost_presentations x where x.boost_id = b.id and x.prospect_id = p.id)
     and not exists (select 1 from public.outreach_recipients r where r.prospect_id = p.id and r.status in ('PENDING', 'QUEUED', 'SENDING'))
   order by (left(coalesce(p.postal_code, ''), 2) = b.dep) desc, (p.region is not distinct from b.home) desc, p.last_contacted_at nulls first
   limit greatest(0, least(p_limit, 200));
$function$;
