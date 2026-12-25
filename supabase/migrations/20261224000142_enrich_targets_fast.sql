-- Recherche d'adresses pour les campagnes des clients : l'ancienne version appelait boost_pick_prospects une fois par
-- campagne (plus de 50 s pour 29 campagnes, limite 8 s) et échouait à chaque passage. Une seule lecture ici, et chaque
-- client a sa part : plus il lui reste peu d'entreprises à contacter, plus ses recherches passent tôt.
create or replace function public.boost_enrich_targets(p_limit integer)
 returns table(id uuid)
 language sql
 stable security definer
 set search_path to ''
as $function$
  with recursive codes(naf) as (
    -- Codes d'activité présents dans la base (lecture par sauts dans l'index)
    (select q.naf_code from public.outreach_prospects q where q.naf_code is not null order by q.naf_code limit 1)
    union all
    select (select q.naf_code from public.outreach_prospects q where q.naf_code > codes.naf order by q.naf_code limit 1)
      from codes where codes.naf is not null
  ),
  v as materialized (
    select b.id, b.targeting -> 'nafs' as nafs, coalesce(b.targeting -> 'regions', '[]') as regions,
           case when jsonb_array_length(coalesce(b.targeting -> 'departments', '[]')) + jsonb_array_length(coalesce(b.targeting -> 'regions', '[]')) > 0
                then coalesce(b.targeting -> 'departments', '[]')
                else jsonb_build_array(public.dep_code(c.postal_code)) end as deps
      from public.visibility_boosts b
      join public.companies c on c.id = b.company_id
     where b.status = 'ACTIVE' and b.target = 'COMPANY'
       and jsonb_array_length(coalesce(b.targeting -> 'nafs', '[]')) > 0
  ),
  w as materialized (
    select v.id as boost, codes.naf, min(n.pos) as pos
      from v cross join lateral jsonb_array_elements_text(v.nafs) with ordinality n(pat, pos)
      join codes on codes.naf like n.pat
     group by 1, 2
  ),
  c as materialized (
    select z.boosts, z.poss, q.id, q.is_individual_entrepreneur as solo, coalesce(q.email, '') <> '' as ready
      from (select w.naf, d.dep, array_agg(w.boost) as boosts, array_agg(w.pos) as poss
              from w join v on v.id = w.boost cross join lateral jsonb_array_elements_text(v.deps) d(dep) group by 1, 2) z
      join public.outreach_prospects q on q.naf_code = z.naf and q.department_code = z.dep
     where q.status = 'ACTIVE' and q.linkprob2b_company_id is null
       and case when coalesce(q.email, '') <> '' then q.last_contacted_at is null
                when q.enrichment_status = 'PENDING' then q.enrichment_deferred_until is null or q.enrichment_deferred_until < now()
                else q.enriched_at < now() - interval '30 days' end
    union all
    select z.boosts, z.poss, q.id, q.is_individual_entrepreneur, coalesce(q.email, '') <> ''
      from (select w.naf, r.region, array_agg(w.boost) as boosts, array_agg(w.pos) as poss
              from w join v on v.id = w.boost cross join lateral jsonb_array_elements_text(v.regions) r(region) group by 1, 2) z
      join public.outreach_prospects q on q.naf_code = z.naf and q.region = z.region
     where q.status = 'ACTIVE' and q.linkprob2b_company_id is null
       and case when coalesce(q.email, '') <> '' then q.last_contacted_at is null
                when q.enrichment_status = 'PENDING' then q.enrichment_deferred_until is null or q.enrichment_deferred_until < now()
                else q.enriched_at < now() - interval '30 days' end
  ),
  x as (select u.boost, u.pos, c.id, c.solo, c.ready from c cross join lateral unnest(c.boosts, c.poss) u(boost, pos)),
  a as (select x.boost, count(*) filter (where x.ready) as n from x group by x.boost),
  t as (
    select x.id, a.n, row_number() over (partition by x.boost order by x.solo, x.pos, x.id) as rn
      from x join a on a.boost = x.boost where not x.ready
  )
  select t.id from t group by t.id
   order by min(t.rn * (1 + least(t.n, 3000) / 100.0))
   limit greatest(0, least(p_limit, 2000));
$function$;

revoke all on function public.boost_enrich_targets(integer) from public, anon, authenticated;
grant execute on function public.boost_enrich_targets(integer) to service_role;
