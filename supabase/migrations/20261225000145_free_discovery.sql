-- Règle du gratuit au lancement payant (décision du fondateur du 25/12), en sommeil tant que « billing.credits_enabled » est faux :
--  * inscrit après le lancement : 5 fiches d'offres ou 3 jours de consultation, au premier des deux, une seule fois ;
--  * inscrit avant le lancement : offre payante dès la première nouvelle fiche ;
--  * dans tous les cas, une fiche déjà ouverte, dans ses candidatures ou mise en favori avant le lancement reste accessible.
-- L'annonce officielle suit la même règle que la fiche. Pro (100 par mois) et Business (sans limite) ne changent pas.

create or replace function public.paid_launched_at() returns timestamptz
language sql stable security definer set search_path to '' as $$
  select (value #>> '{}')::timestamptz from public.platform_settings where key = 'billing.launched_at';
$$;
revoke all on function public.paid_launched_at() from public, anon, authenticated;
grant execute on function public.paid_launched_at() to service_role;

create or replace function public.free_discovery(p_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare v_former boolean; v_used integer; v_days integer; v_today boolean; v_reason text;
        c_limit constant integer := 5; c_days constant integer := 3;
begin
  select coalesce(u.created_at < public.paid_launched_at(), false) into v_former from public.users u where u.id = p_user_id;
  if v_former is null then return null; end if;
  select count(distinct opportunity_id), count(distinct (created_at at time zone 'Europe/Paris')::date),
         coalesce(bool_or((created_at at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date), false)
    into v_used, v_days, v_today from public.offer_views where user_id = p_user_id;
  v_reason := case when v_former then 'FORMER' when v_used >= c_limit then 'VIEWS' when v_days >= c_days and not v_today then 'DAYS' end;
  return jsonb_build_object('former', v_former, 'used', v_used, 'limit', c_limit, 'days', v_days, 'max_days', c_days, 'ended', v_reason is not null, 'reason', v_reason);
end;
$$;
revoke all on function public.free_discovery(uuid) from public, anon, authenticated;
grant execute on function public.free_discovery(uuid) to service_role;

create or replace function public.consume_offer_view(p_opportunity_id uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_month date := (date_trunc('month', now() at time zone 'Europe/Paris'))::date;
        v_uid uuid := auth.uid(); w public.credit_wallets; v_limit integer; v_used integer; d jsonb;
begin
  if v_uid is null then return jsonb_build_object('allowed', true); end if;
  if not public.credits_enabled() then return jsonb_build_object('allowed', true, 'enabled', false); end if;
  -- Verrouille le portefeuille : deux fiches ouvertes en même temps ne dépassent pas la limite
  w := public.credit_wallet_refresh(v_uid);

  if w.plan not in ('PRO', 'BUSINESS') then
    d := public.free_discovery(v_uid) || jsonb_build_object('enabled', true, 'plan', w.plan);
    if exists (select 1 from public.offer_views where user_id = v_uid and opportunity_id = p_opportunity_id)
       or exists (select 1 from public.favorites where user_id = v_uid and opportunity_id = p_opportunity_id and created_at < public.paid_launched_at())
       or exists (select 1 from public.pipeline_items pi join public.company_members m on m.company_id = pi.company_id
                   where m.user_id = v_uid and pi.opportunity_id = p_opportunity_id) then
      return d || jsonb_build_object('allowed', true);
    end if;
    if (d ->> 'ended')::boolean then return d || jsonb_build_object('allowed', false); end if;
    insert into public.offer_views (user_id, opportunity_id, month) values (v_uid, p_opportunity_id, v_month) on conflict do nothing;
    return d || jsonb_build_object('allowed', true, 'used', (d ->> 'used')::int + 1);
  end if;

  v_limit := public.offer_view_limit(w.plan);
  select count(*) into v_used from public.offer_views where user_id = v_uid and month = v_month;
  if v_limit is not null and v_used >= v_limit
     and not exists (select 1 from public.offer_views where user_id = v_uid and month = v_month and opportunity_id = p_opportunity_id) then
    return jsonb_build_object('allowed', false, 'enabled', true, 'plan', w.plan, 'used', v_used, 'limit', v_limit);
  end if;
  insert into public.offer_views (user_id, opportunity_id, month) values (v_uid, p_opportunity_id, v_month) on conflict do nothing;
  if found then v_used := v_used + 1; end if;
  return jsonb_build_object('allowed', true, 'enabled', true, 'plan', w.plan, 'used', v_used, 'limit', v_limit);
end;
$$;

-- Annonce officielle : même droit que la fiche en Gratuit, sans limite en Pro et Business
create or replace function public.consume_official_link(p_opportunity_id uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare w public.credit_wallets;
begin
  if auth.uid() is null then return jsonb_build_object('allowed', true); end if;
  if not public.credits_enabled() then return jsonb_build_object('allowed', true, 'enabled', false); end if;
  w := public.credit_wallet_refresh(auth.uid());
  if w.plan in ('PRO', 'BUSINESS') then return jsonb_build_object('allowed', true, 'enabled', true, 'plan', w.plan); end if;
  return public.consume_offer_view(p_opportunity_id);
end;
$$;

-- Bouton de lancement remis en accord avec les décisions : essai de 7 jours avec carte pour tous, plus aucun mois
-- offert aux anciens ni essai sans carte aux nouveaux, tarif fondateur fermé. Appelé par personne tant que le fondateur n'a pas dit « on lance ».
create or replace function public.launch_paid_offer(p_ends_at timestamptz default null, p_seats int default 30)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_at timestamptz := now();
begin
  insert into public.platform_settings (key, value, description) values
    ('billing.free_launch', 'false'::jsonb, 'Phase gratuite'),
    ('billing.credits_enabled', 'true'::jsonb, 'Limites de l''offre Gratuite'),
    ('billing.card_trial', '{"enabled": true, "days": 7}'::jsonb, 'Essai de 7 jours avec carte'),
    ('billing.launched_at', to_jsonb(v_at), 'Date du lancement payant')
  on conflict (key) do update set value = excluded.value, updated_at = now();
  update public.platform_settings set value = value || jsonb_build_object('enabled', false), updated_at = now() where key = 'founder_offer';
  return jsonb_build_object('launched_at', v_at, 'trials', 0);
end;
$$;
revoke all on function public.launch_paid_offer(timestamptz, int) from public, anon, authenticated;
grant execute on function public.launch_paid_offer(timestamptz, int) to service_role;
