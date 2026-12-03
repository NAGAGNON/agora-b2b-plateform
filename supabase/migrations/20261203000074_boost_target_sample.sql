-- Aperçu de la cible (offre « Visibilité ») : quelques entreprises de la base qui correspondent au ciblage,
-- avec nom, ville et activité seulement (jamais l'e-mail). Exclut celles déjà présentées par l'entreprise.
create or replace function public.boost_target_sample(p_company_id uuid, p_targeting jsonb default '{}'::jsonb, p_limit int default 12)
returns table (name text, city text, activity text, region text) language plpgsql stable security definer set search_path = '' as $$
declare t jsonb := coalesce(p_targeting, '{}'::jsonb); home text;
begin
  if not public.is_company_member(p_company_id) then return; end if;
  select c.region into home from public.companies c where c.id = p_company_id;
  return query
  select p.name, p.city, p.naf_label, p.region
    from public.outreach_prospects p
   where p.status = 'ACTIVE' and coalesce(p.email, '') <> '' and p.linkprob2b_company_id is null
     and (jsonb_array_length(coalesce(t -> 'sectors', '[]')) = 0
          or p.sectors && array(select jsonb_array_elements_text(t -> 'sectors'))
          or p.naf_code = any(array(select jsonb_array_elements_text(coalesce(t -> 'nafs', '[]')))))
     and (jsonb_array_length(coalesce(t -> 'regions', '[]')) = 0 or p.region = any(array(select jsonb_array_elements_text(t -> 'regions'))))
     and (jsonb_array_length(coalesce(t -> 'sizes', '[]')) = 0
          or public.prospect_size(p.size_range, p.is_individual_entrepreneur) = any(array(select jsonb_array_elements_text(t -> 'sizes'))))
     and not exists (select 1 from public.outreach_suppressions s where (s.kind = 'EMAIL' and s.value = lower(p.email)) or (s.kind = 'SIREN' and s.value = p.siren))
     and not exists (select 1 from public.boost_presentations x join public.visibility_boosts v on v.id = x.boost_id
                      where v.company_id = p_company_id and x.prospect_id = p.id)
   limit greatest(0, least(p_limit, 30));
end;
$$;
revoke all on function public.boost_target_sample(uuid, jsonb, int) from public, anon;
grant execute on function public.boost_target_sample(uuid, jsonb, int) to authenticated;
