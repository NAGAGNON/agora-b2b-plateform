-- Visibilité : ciblage géographique précis.
-- 1) Outre-mer : le département se lit sur 3 chiffres (971 Guadeloupe, 972 Martinique…), sinon « 97 » mélangeait tout.
-- 2) Client sans zone choisie : son département d'abord (élargissement 0), puis sa région (1), la France seulement en 2
--    (le code n'élargit plus au-delà de la région). Avant, l'élargissement 0 couvrait déjà toute la France.
-- 4) Taille d'entreprise inconnue (99 % de la base) : acceptée, sinon un filtre de taille ne trouve personne.
-- 3) Zone choisie (départements et/ou régions) : l'entreprise doit être dans l'un d'eux, sans élargissement.

create or replace function public.dep_code(p_postal text)
 returns text language sql immutable set search_path to ''
as $$ select case when left(coalesce(p_postal, ''), 2) = '97' then left(p_postal, 3) else left(coalesce(p_postal, ''), 2) end $$;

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
          or p.naf_code = any(array(select jsonb_array_elements_text(coalesce(b.t -> 'nafs', '[]')))))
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
   order by (public.dep_code(p.postal_code) = b.dep) desc, (p.naf_code = any(array(select jsonb_array_elements_text(coalesce(b.t -> 'nafs', '[]'))))) desc, (p.region is not distinct from b.home) desc, p.last_contacted_at nulls first
   limit greatest(0, least(p_limit, 500));
$function$;
revoke all on function public.boost_pick_prospects(uuid, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.boost_pick_prospects(uuid, integer, integer, integer) to service_role;

-- Compteur du formulaire : mêmes règles que l'envoi (départements, zone par défaut = département du client,
-- entreprises jamais contactées), pour afficher au client le nombre réel d'entreprises joignables.
create or replace function public.boost_audience(p_company_id uuid, p_targeting jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_members int; v_prospects int; t jsonb := coalesce(p_targeting, '{}'::jsonb); v_dep text;
  v_zoned boolean := jsonb_array_length(coalesce(p_targeting -> 'departments', '[]')) + jsonb_array_length(coalesce(p_targeting -> 'regions', '[]')) > 0;
begin
  if not public.is_company_member(p_company_id) then return jsonb_build_object('members', 0, 'prospects', 0); end if;
  select public.dep_code(c.postal_code) into v_dep from public.companies c where c.id = p_company_id;
  select count(*)::int into v_members from public.companies c
   where c.status = 'ACTIVE' and not c.is_demo and c.id <> p_company_id and public.boost_target_matches(t, c.id);
  select count(*)::int into v_prospects from public.outreach_prospects p
   where p.status = 'ACTIVE' and coalesce(p.email, '') <> '' and p.linkprob2b_company_id is null and p.last_contacted_at is null
     and (jsonb_array_length(coalesce(t -> 'sectors', '[]')) = 0
          or p.sectors && array(select jsonb_array_elements_text(t -> 'sectors'))
          or p.naf_code = any(array(select jsonb_array_elements_text(coalesce(t -> 'nafs', '[]')))))
     and (case when v_zoned then
                 public.dep_code(p.postal_code) = any(array(select jsonb_array_elements_text(coalesce(t -> 'departments', '[]'))))
                 or p.region = any(array(select jsonb_array_elements_text(coalesce(t -> 'regions', '[]'))))
               else coalesce(v_dep, '') <> '' and public.dep_code(p.postal_code) = v_dep end)
     and (jsonb_array_length(coalesce(t -> 'sizes', '[]')) = 0
          or public.prospect_size(p.size_range, p.is_individual_entrepreneur) is null
          or public.prospect_size(p.size_range, p.is_individual_entrepreneur) = any(array(select jsonb_array_elements_text(t -> 'sizes'))))
     and not exists (select 1 from public.outreach_suppressions s where (s.kind = 'EMAIL' and s.value = lower(p.email)) or (s.kind = 'SIREN' and s.value = p.siren));
  return jsonb_build_object('members', v_members, 'prospects', v_prospects);
end;
$$;
revoke all on function public.boost_audience(uuid, jsonb) from public, anon;
grant execute on function public.boost_audience(uuid, jsonb) to authenticated;
