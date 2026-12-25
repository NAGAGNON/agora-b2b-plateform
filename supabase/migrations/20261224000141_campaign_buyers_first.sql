-- Campagnes : les vrais acheteurs d'abord, dans l'ordre de la liste, et les adresses d'entreprise avant les boîtes
-- grand public. Depuis le 10/12, 0 réponse sur 2 198 e-mails envoyés à des adresses Gmail, contre 9 sur 4 306 pour les
-- adresses d'entreprise. Aucune entreprise n'est écartée : seul l'ordre d'envoi change.
create or replace function public.free_mail_domains() returns text[]
language sql immutable parallel safe set search_path to ''
as $$ select array['gmail.com','googlemail.com','orange.fr','wanadoo.fr','free.fr','sfr.fr','neuf.fr','numericable.fr','laposte.net','bbox.fr','hotmail.fr','hotmail.com','outlook.fr','outlook.com','live.fr','live.com','msn.com','yahoo.fr','yahoo.com','icloud.com','aol.com','club-internet.fr'] $$;

create or replace function public.boost_pick_prospects(p_boost_id uuid, p_limit integer, p_min_days integer default 90, p_widen integer default 0)
returns table(id uuid, email text)
language plpgsql stable security definer set search_path to ''
as $fn$
begin
  return query execute $q$
  with b as materialized (
    select v.id, v.objective, c.region as home, public.postal_dep(c.postal_code) as dep,
           coalesce((select pr.sectors from public.company_profiles pr where pr.company_id = c.id), '{}') as own,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'sectors', '[]'))) as sectors,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'nafs', '[]'))) as nafs,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'departments', '[]'))) as deps,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'regions', '[]'))) as regions,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'sizes', '[]'))) as sizes
      from public.visibility_boosts v join public.companies c on c.id = v.company_id where v.id = $1),
  bz as materialized (select b.*, cardinality(b.deps) + cardinality(b.regions) > 0 as zoned from b),
  p as (select q.*, coalesce(q.department_code, public.postal_dep(q.postal_code)) as area, coalesce(q.naf_code, q.naf_hint) as job from public.outreach_prospects q
         where q.status = 'ACTIVE' and coalesce(q.email, '') <> '' and q.linkprob2b_company_id is null
           and (coalesce(q.naf_code, q.naf_hint) is not null or cardinality(coalesce(q.sectors, '{}')) > 0))
  select p.id, lower(p.email)
    from bz b cross join p
   where (cardinality(b.sectors) = 0 or p.sectors && b.sectors or p.job like any(b.nafs))
     and not (b.objective = 'CLIENTS' and cardinality(b.sectors) = 0 and coalesce(p.sectors, '{}') && b.own)
     and (case
            when b.zoned then p.area = any(b.deps) or p.region = any(b.regions)
            when $4 = 0 then b.dep is not null and p.area = b.dep
            when $4 = 1 then (b.home is not null and p.region = b.home) or (b.home is null and p.area = b.dep)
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
   order by coalesce(p.job like any(b.nafs), false) desc,
            split_part(lower(p.email), '@', 2) = any(public.free_mail_domains()),
            coalesce(array_position(b.nafs, p.job), 50),
            (coalesce(p.public_awards_count, 0) > 0) desc,
            coalesce(p.area = b.dep, false) desc, (p.region is not distinct from b.home) desc,
            (p.icebreaker is not null) desc, p.last_contacted_at nulls first
   limit greatest(0, least($2, 500))
  $q$ using p_boost_id, p_limit, p_min_days, p_widen;
end;
$fn$;
