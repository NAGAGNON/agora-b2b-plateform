-- Recherche d'e-mails pour les campagnes de visibilité :
-- 1. Toute campagne en cours compte, même quand sa file d'envoi est vide (statut « SENT ») : c'est justement
--    quand elle n'a plus d'entreprises à présenter qu'il faut chercher de nouvelles adresses (bug du 16/12 :
--    341 entreprises de nettoyage d'Ille-et-Vilaine jamais cherchées pour RC Services).
-- 2. Les campagnes qui ont le moins d'entreprises disponibles passent en premier.
create or replace function public.boost_enrich_targets(p_limit integer)
 returns table(id uuid)
 language sql
 stable security definer
 set search_path to ''
as $function$
  with v as materialized (
    select v.*, c.postal_code as home_cp,
           (select count(*) from public.boost_pick_prospects(v.id, 200, 36500, 0)) as available
      from public.visibility_boosts v
      join public.companies c on c.id = v.company_id
     where v.status = 'ACTIVE' and v.target = 'COMPANY'
       and jsonb_array_length(coalesce(v.targeting -> 'nafs', '[]')) > 0
  )
  select p.id
    from v
    join public.outreach_prospects p
      on p.status = 'ACTIVE' and p.email is null and p.linkprob2b_company_id is null
     and p.naf_code like any(array(select jsonb_array_elements_text(coalesce(v.targeting -> 'nafs', '[]'))))
     and (case when jsonb_array_length(coalesce(v.targeting -> 'departments', '[]')) + jsonb_array_length(coalesce(v.targeting -> 'regions', '[]')) > 0
               then public.dep_code(p.postal_code) = any(array(select jsonb_array_elements_text(coalesce(v.targeting -> 'departments', '[]'))))
                    or p.region = any(array(select jsonb_array_elements_text(coalesce(v.targeting -> 'regions', '[]'))))
               else public.dep_code(p.postal_code) = public.dep_code(v.home_cp) end)
   group by p.id
   order by min(v.available), min(case when p.is_individual_entrepreneur then 1 else 0 end)
   limit greatest(0, least(p_limit, 2000));
$function$;
