-- Campagnes de visibilité :
-- 1. les entreprises dont on connaît le département mais pas le code postal (47 727 adresses OpenStreetMap)
--    redeviennent visibles pour les campagnes locales, sans jamais sortir de la zone choisie ;
-- 2. les formules à 50 et 100 entreprises par jour sont acceptées (elles étaient refusées depuis le 16/12) ;
-- 3. le prix enregistré suit la grille validée le 16/12 (celle affichée sur le site) ;
-- 4. les départements et codes d'activité choisis par le client sont conservés ;
-- 5. sans aucune information sur l'activité d'une entreprise, on ne lui écrit pas ; la catégorie précise
--    d'OpenStreetMap (agence immobilière, avocat, hôtel…) sert de repère quand le code officiel manque.

alter table public.outreach_prospects add column if not exists naf_hint text;
comment on column public.outreach_prospects.naf_hint is 'Code d''activité équivalent à la catégorie OpenStreetMap (ciblage seulement, jamais affiché ; naf_code, officiel, prime)';

-- Département d'un code postal (Corse 2A / 2B, outre-mer sur 3 chiffres) ; null si le code est absent ou masqué
create or replace function public.postal_dep(p_postal text)
returns text language sql immutable set search_path to ''
as $$
  select case
    when p_postal is null or p_postal !~ '^\d{5}$' then null
    when left(p_postal, 2) = '97' then left(p_postal, 3)
    when left(p_postal, 2) = '20' then case when left(p_postal, 3) in ('200', '201') then '2A' else '2B' end
    else left(p_postal, 2)
  end
$$;

-- Région toujours déduite du département quand elle manque
create or replace function public.prospect_fill_region()
returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  if new.region is null then
    select d.region into new.region from public.departments d where d.code = coalesce(new.department_code, public.postal_dep(new.postal_code));
  end if;
  return new;
end;
$$;
drop trigger if exists outreach_prospects_fill_region on public.outreach_prospects;
create trigger outreach_prospects_fill_region before insert or update of department_code, postal_code on public.outreach_prospects
  for each row execute function public.prospect_fill_region();
update public.outreach_prospects p set region = d.region
  from public.departments d
 where p.region is null and d.code = coalesce(p.department_code, public.postal_dep(p.postal_code));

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
            (coalesce(p.public_awards_count, 0) > 0) desc,
            coalesce(p.area = b.dep, false) desc, (p.region is not distinct from b.home) desc,
            (p.icebreaker is not null) desc, p.last_contacted_at nulls first
   limit greatest(0, least($2, 500))
  $q$ using p_boost_id, p_limit, p_min_days, p_widen;
end;
$fn$;

-- Aperçu affiché au client : même règle que l'envoi
create or replace function public.boost_audience(p_company_id uuid, p_targeting jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare v_members int; v_prospects int; t jsonb := coalesce(p_targeting, '{}'::jsonb); v_dep text;
  v_sectors text[] := array(select jsonb_array_elements_text(coalesce(t -> 'sectors', '[]')));
  v_nafs text[] := array(select jsonb_array_elements_text(coalesce(t -> 'nafs', '[]')));
  v_deps text[] := array(select jsonb_array_elements_text(coalesce(t -> 'departments', '[]')));
  v_regions text[] := array(select jsonb_array_elements_text(coalesce(t -> 'regions', '[]')));
  v_sizes text[] := array(select jsonb_array_elements_text(coalesce(t -> 'sizes', '[]')));
begin
  if not public.is_company_member(p_company_id) then return jsonb_build_object('members', 0, 'prospects', 0); end if;
  select public.postal_dep(c.postal_code) into v_dep from public.companies c where c.id = p_company_id;
  select count(*)::int into v_members from public.companies c
   where c.status = 'ACTIVE' and not c.is_demo and c.id <> p_company_id and public.boost_target_matches(t, c.id);
  select count(*)::int into v_prospects from public.outreach_prospects p
   where p.status = 'ACTIVE' and coalesce(p.email, '') <> '' and p.linkprob2b_company_id is null and p.last_contacted_at is null
     and (coalesce(p.naf_code, p.naf_hint) is not null or cardinality(coalesce(p.sectors, '{}')) > 0)
     and (cardinality(v_sectors) = 0 or p.sectors && v_sectors or coalesce(p.naf_code, p.naf_hint) like any(v_nafs))
     and (case when cardinality(v_deps) + cardinality(v_regions) > 0
               then coalesce(p.department_code, public.postal_dep(p.postal_code)) = any(v_deps) or p.region = any(v_regions)
               else v_dep is not null and coalesce(p.department_code, public.postal_dep(p.postal_code)) = v_dep end)
     and (cardinality(v_sizes) = 0
          or public.prospect_size(p.size_range, p.is_individual_entrepreneur) is null
          or public.prospect_size(p.size_range, p.is_individual_entrepreneur) = any(v_sizes))
     and not exists (select 1 from public.outreach_suppressions s where (s.kind = 'EMAIL' and s.value = lower(p.email)) or (s.kind = 'SIREN' and s.value = p.siren));
  return jsonb_build_object('members', v_members, 'prospects', v_prospects);
end;
$$;

alter table public.visibility_boosts drop constraint if exists visibility_boosts_daily_presentations_check;
alter table public.visibility_boosts add constraint visibility_boosts_daily_presentations_check
  check (daily_presentations in (0, 5, 10, 20, 40, 50, 80, 100, 200, 300, 400, 500));

-- Grille forfaitaire validée le 16/12 (identique à CAMPAIGN_GRID_HT, src/lib/visibility.ts)
create or replace function public.campaign_price_ht(p_daily integer, p_days integer)
returns numeric language sql immutable set search_path to ''
as $$
  select case
    when p_daily <= 0 then 0
    when p_daily <= 20 then case p_days when 7 then 89 when 14 then 149 when 30 then 249 when 60 then 449 end
    when p_daily <= 50 then case p_days when 7 then 149 when 14 then 249 when 30 then 399 when 60 then 699 end
    else case p_days when 7 then 229 when 14 then 399 when 30 then 649 when 60 then 1149 end
  end::numeric
$$;

create or replace function public.request_visibility_boost(p_company_id uuid, p_target text, p_opportunity_id uuid, p_daily integer, p_featured_days integer, p_duration_days integer, p_price_ht numeric, p_targeting jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path to ''
as $$
declare v_id uuid; v_free boolean := public.free_launch(); v_t jsonb;
  v_day numeric; v_full numeric; v_left int; v_covered int := 0; v_price numeric;
begin
  if not public.is_company_admin(p_company_id) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  if p_target = 'NEED' and not exists (
    select 1 from public.opportunities o where o.id = p_opportunity_id and o.company_id = p_company_id and o.status = 'PUBLISHED' and o.origin = 'INTERNAL'
  ) then raise exception 'Besoin introuvable ou non publié' using errcode = 'P0001'; end if;
  -- Prix calculé ici, jamais repris du navigateur : grille forfaitaire (« À la une » inclus), moins les présentations
  -- incluses dans l'abonnement (Pro 100, Business 400 par mois) ; « À la une » vendu seul à 1 € HT par jour.
  v_day := case p_daily when 0 then 0 when 5 then 1.5 when 10 then 2.5 when 20 then 4 when 40 then 7 when 50 then 8 when 80 then 13 when 100 then 15 when 200 then 32.5 when 300 then 48.75 when 400 then 65 when 500 then 81.25 end;
  v_full := case when p_daily > 0 then public.campaign_price_ht(p_daily, p_duration_days) else coalesce(p_featured_days, 0) end;
  if v_day is null or v_full is null then raise exception 'Choix invalide' using errcode = 'P0001'; end if;
  v_left := greatest(0, (case public.company_plan(p_company_id) when 'BUSINESS' then 400 when 'PRO' then 100 else 0 end)
    - coalesce((select sum(b.included_presentations) from public.visibility_boosts b
                 where b.company_id = p_company_id and b.created_at >= date_trunc('month', now())
                   and b.status not in ('REJECTED', 'CANCELLED')), 0))::int;
  if p_daily > 0 then v_covered := least(v_left, p_daily * p_duration_days); end if;
  v_price := greatest(0, round(v_full - case when p_daily > 0 then v_covered * v_day / p_daily else 0 end, 2));
  v_t := jsonb_strip_nulls(jsonb_build_object(
    'sectors', (select jsonb_agg(x) from (select jsonb_array_elements_text(coalesce(p_targeting -> 'sectors', '[]')) x limit 40) s),
    'nafs', (select jsonb_agg(x) from (select jsonb_array_elements_text(coalesce(p_targeting -> 'nafs', '[]')) x limit 80) s where x ~ '^\d{2}(\.[0-9A-Z]{0,3})?%?$'),
    'regions', (select jsonb_agg(x) from (select jsonb_array_elements_text(coalesce(p_targeting -> 'regions', '[]')) x limit 40) s),
    'departments', (select jsonb_agg(x) from (select jsonb_array_elements_text(coalesce(p_targeting -> 'departments', '[]')) x limit 30) s where x ~ '^(\d{2}|2A|2B|97\d)$'),
    'sizes', (select jsonb_agg(x) from jsonb_array_elements_text(coalesce(p_targeting -> 'sizes', '[]')) x where x in ('INDEPENDANT', 'TPE', 'PME', 'ETI', 'GE')),
    'kinds', (select jsonb_agg(x) from jsonb_array_elements_text(coalesce(p_targeting -> 'kinds', '[]')) x where x in ('SUPPLIER', 'BUYER', 'BOTH'))
  ));
  insert into public.visibility_boosts (company_id, target, opportunity_id, daily_presentations, featured_days, duration_days, price_ht, included_presentations, free_launch, requested_by, targeting,
                                        status, starts_at, ends_at, featured_until, reviewed_at, note)
  values (p_company_id, p_target, case when p_target = 'NEED' then p_opportunity_id end, p_daily, p_featured_days, p_duration_days,
          case when v_free then 0 else v_price end, v_covered, v_free, auth.uid(), coalesce(v_t, '{}'::jsonb),
          case when v_free then 'ACTIVE' else 'PENDING' end,
          case when v_free then now() end,
          case when v_free then now() + make_interval(days => p_duration_days) end,
          case when v_free and p_featured_days > 0 then now() + make_interval(days => p_featured_days) end,
          case when v_free then now() end,
          case when v_free then 'Démarrage automatique' end)
  returning id into v_id;
  insert into public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), case when v_free then 'visibility.started_auto' else 'visibility.requested' end, 'company', p_company_id,
          jsonb_build_object('boost_id', v_id, 'target', p_target, 'daily', p_daily, 'featured_days', p_featured_days, 'days', p_duration_days, 'targeting', v_t));
  perform public.notify_user(u.id, 'visibility_pending',
      case when v_free then 'Nouvelle offre de visibilité démarrée' else 'Demande de visibilité en attente de paiement' end,
      (select name from public.companies where id = p_company_id), '/admin/visibilite', false)
     from public.users u where u.platform_role in ('ADMIN', 'SUPER_ADMIN') and u.status = 'ACTIVE';
  return v_id;
exception when unique_violation then
  raise exception 'Une offre est déjà en cours pour cette cible' using errcode = 'P0001';
end;
$$;

create or replace function public.import_osm_prospects(batch jsonb)
returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare v_upd int:=0; v_ins_s int:=0; v_ins_e int:=0; v_hint int:=0;
  src text := 'OpenStreetMap (données ouvertes, ODbL)';
  esrc text := 'OpenStreetMap (données ouvertes, ODbL) — adresse publiée pour l''entreprise';
begin
  -- Entreprises déjà connues sans code officiel : on complète seulement leur repère d'activité
  update outreach_prospects p set naf_hint = r.h, sectors = case when cardinality(p.sectors) = 0 and r.sec is not null then array[r.sec] else p.sectors end, updated_at = now()
    from jsonb_to_recordset(batch) r(e text, h text, sec text)
   where lower(p.email) = lower(r.e) and p.naf_code is null and r.h is not null and p.naf_hint is distinct from r.h;
  get diagnostics v_hint = row_count;
  create temp table _r on commit drop as
  select distinct on (lower(r.e)) r.n, lower(r.e) e, nullif(left(r.s,9),'') siren, r.s siret, r.pc, r.c, r.d, r.w, r.p, r.h,
         case when r.sec is null then '{}'::text[] else array[r.sec] end sec
  from jsonb_to_recordset(batch) r(n text, e text, s text, pc text, c text, d text, w text, p text, sec text, h text)
  where not exists (select 1 from outreach_suppressions x where x.value in (lower(r.e), split_part(lower(r.e),'@',2)))
    and not exists (select 1 from outreach_prospects p where lower(p.email)=lower(r.e));
  update outreach_prospects p set email=r.e, email_source=esrc, enrichment_status='FOUND', enriched_at=now(),
    phone=coalesce(p.phone,r.p), website=coalesce(p.website,r.w), naf_hint=coalesce(p.naf_hint,r.h),
    sectors=case when cardinality(p.sectors)=0 then r.sec else p.sectors end, updated_at=now()
  from _r r where r.siren is not null and p.siren=r.siren and p.email is null and p.status='ACTIVE';
  get diagnostics v_upd = row_count;
  insert into outreach_prospects(name, siren, siret, city, postal_code, department_code, website, email, email_source, phone, source, enrichment_status, sectors, naf_hint, enriched_at)
  select r.n, r.siren, r.siret, r.c, r.pc, r.d, r.w, r.e, esrc, r.p, src, 'FOUND', r.sec, r.h, now() from _r r
  where r.siren is not null and not exists (select 1 from outreach_prospects p where p.siren=r.siren)
  on conflict do nothing;
  get diagnostics v_ins_s = row_count;
  insert into outreach_prospects(name, city, postal_code, department_code, website, email, email_source, phone, source, enrichment_status, sectors, naf_hint, enriched_at)
  select r.n, r.c, r.pc, r.d, r.w, r.e, esrc, r.p, src, 'FOUND', r.sec, r.h, now() from _r r where r.siren is null
  on conflict do nothing;
  get diagnostics v_ins_e = row_count;
  drop table _r;
  return jsonb_build_object('updated',v_upd,'new_siren',v_ins_s,'new_nosiren',v_ins_e,'hints',v_hint);
end $$;
