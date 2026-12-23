-- Cadeau de Noël (accord du fondateur du 23/12) : -50 % sur la prochaine campagne payante, du 15 janvier au
-- 15 février 2027, une fois par entreprise, seulement si le cadeau a été ouvert. Appliqué ici, jamais par le navigateur.
-- Une demande refusée ou annulée rend la réduction. Sans effet tant que les campagnes sont gratuites.
-- Retour arrière : recréer request_visibility_boost (migration 20261223000135), supprimer campaign_discount et la colonne.
alter table public.visibility_boosts add column if not exists discount_percent int not null default 0 check (discount_percent between 0 and 100);

create or replace function public.campaign_discount(p_company_id uuid)
returns int language sql stable security definer set search_path = '' as $$
  select coalesce((
    select least(100, greatest(0, (g.detail ->> 'percent')::int)) from public.gifts g
     where g.company_id = p_company_id and g.occasion = 'noel-2026' and public.is_company_member(p_company_id)
       and (now() at time zone 'Europe/Paris')::date between (g.detail ->> 'from')::date and (g.detail ->> 'until')::date
       and not exists (select 1 from public.visibility_boosts b
                        where b.company_id = p_company_id and b.discount_percent > 0 and b.status not in ('REJECTED', 'CANCELLED'))
  ), 0);
$$;
revoke all on function public.campaign_discount(uuid) from public, anon;
grant execute on function public.campaign_discount(uuid) to authenticated, service_role;

create or replace function public.request_visibility_boost(p_company_id uuid, p_target text, p_opportunity_id uuid, p_daily integer, p_featured_days integer, p_duration_days integer, p_price_ht numeric, p_targeting jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path to ''
as $$
declare v_id uuid; v_free boolean := public.free_launch(); v_t jsonb; v_end timestamptz := 'infinity';
  v_day numeric; v_full numeric; v_left int; v_covered int := 0; v_price numeric; v_discount int := 0;
begin
  if not public.is_company_admin(p_company_id) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  -- Campagne offerte : elle s'arrête au plus tard la veille du lancement payant
  if v_free and public.free_until() > now() then v_end := public.free_until(); end if;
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
  -- Cadeau de Noël : première campagne payante à moitié prix, une seule fois par entreprise
  if not v_free and p_daily > 0 then
    perform 1 from public.gifts where company_id = p_company_id for update;
    v_discount := public.campaign_discount(p_company_id);
    v_price := round(v_price * (100 - v_discount) / 100, 2);
  end if;
  v_t := jsonb_strip_nulls(jsonb_build_object(
    'sectors', (select jsonb_agg(x) from (select jsonb_array_elements_text(coalesce(p_targeting -> 'sectors', '[]')) x limit 40) s),
    'nafs', (select jsonb_agg(x) from (select jsonb_array_elements_text(coalesce(p_targeting -> 'nafs', '[]')) x limit 80) s where x ~ '^\d{2}(\.[0-9A-Z]{0,3})?%?$'),
    'regions', (select jsonb_agg(x) from (select jsonb_array_elements_text(coalesce(p_targeting -> 'regions', '[]')) x limit 40) s),
    'departments', (select jsonb_agg(x) from (select jsonb_array_elements_text(coalesce(p_targeting -> 'departments', '[]')) x limit 30) s where x ~ '^(\d{2}|2A|2B|97\d)$'),
    'sizes', (select jsonb_agg(x) from jsonb_array_elements_text(coalesce(p_targeting -> 'sizes', '[]')) x where x in ('INDEPENDANT', 'TPE', 'PME', 'ETI', 'GE')),
    'kinds', (select jsonb_agg(x) from jsonb_array_elements_text(coalesce(p_targeting -> 'kinds', '[]')) x where x in ('SUPPLIER', 'BUYER', 'BOTH'))
  ));
  insert into public.visibility_boosts (company_id, target, opportunity_id, daily_presentations, featured_days, duration_days, price_ht, included_presentations, discount_percent, free_launch, requested_by, targeting,
                                        status, starts_at, ends_at, featured_until, reviewed_at, note)
  values (p_company_id, p_target, case when p_target = 'NEED' then p_opportunity_id end, p_daily, p_featured_days, p_duration_days,
          case when v_free then 0 else v_price end, v_covered, v_discount, v_free, auth.uid(), coalesce(v_t, '{}'::jsonb),
          case when v_free then 'ACTIVE' else 'PENDING' end,
          case when v_free then now() end,
          case when v_free then least(now() + make_interval(days => p_duration_days), v_end) end,
          case when v_free and p_featured_days > 0 then least(now() + make_interval(days => p_featured_days), v_end) end,
          case when v_free then now() end,
          case when v_free then 'Démarrage automatique' end)
  returning id into v_id;
  insert into public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), case when v_free then 'visibility.started_auto' else 'visibility.requested' end, 'company', p_company_id,
          jsonb_build_object('boost_id', v_id, 'target', p_target, 'daily', p_daily, 'featured_days', p_featured_days, 'days', p_duration_days, 'discount', v_discount, 'targeting', v_t));
  perform public.notify_user(u.id, 'visibility_pending',
      case when v_free then 'Nouvelle offre de visibilité démarrée' else 'Demande de visibilité en attente de paiement' end,
      (select name from public.companies where id = p_company_id), '/admin/visibilite', false)
     from public.users u where u.platform_role in ('ADMIN', 'SUPER_ADMIN') and u.status = 'ACTIVE';
  return v_id;
exception when unique_violation then
  raise exception 'Une offre est déjà en cours pour cette cible' using errcode = 'P0001';
end;
$$;
