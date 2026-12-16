-- Lancement payant (décision du 16/12), en sommeil tant que « billing.credits_enabled » est faux :
-- 1) liens vers l'annonce officielle : Gratuit 2 offres par mois (au 3e, page « limite atteinte »), Pro et Business sans limite.
--    Une offre déjà ouverte dans le mois, ou déjà dans les candidatures de l'entreprise, ne compte pas.
-- 2) nombre réel d'offres de son métier et de sa région publiées ce mois-ci et pas encore consultées (mur des 5 fiches).
create table if not exists public.official_link_clicks (
  user_id uuid not null references public.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  month date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, month, opportunity_id)
);
alter table public.official_link_clicks enable row level security;
revoke all on public.official_link_clicks from anon, authenticated;
create index if not exists official_link_clicks_opportunity_idx on public.official_link_clicks (opportunity_id);

create or replace function public.official_link_limit(p_plan text) returns integer
language sql immutable set search_path to '' as $$
  select case when p_plan in ('PRO', 'BUSINESS') then null else 2 end;
$$;

create or replace function public.consume_official_link(p_opportunity_id uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_month date := (date_trunc('month', now() at time zone 'Europe/Paris'))::date;
        w public.credit_wallets; v_limit integer; v_used integer;
begin
  if auth.uid() is null then return jsonb_build_object('allowed', true); end if;
  if not public.credits_enabled() then return jsonb_build_object('allowed', true, 'enabled', false); end if;
  w := public.credit_wallet_refresh(auth.uid());
  v_limit := public.official_link_limit(w.plan);
  if v_limit is null
     or exists (select 1 from public.official_link_clicks where user_id = auth.uid() and month = v_month and opportunity_id = p_opportunity_id)
     or exists (select 1 from public.pipeline_items pi join public.company_members m on m.company_id = pi.company_id
                 where m.user_id = auth.uid() and pi.opportunity_id = p_opportunity_id) then
    return jsonb_build_object('allowed', true, 'enabled', true, 'plan', w.plan);
  end if;
  select count(*) into v_used from public.official_link_clicks where user_id = auth.uid() and month = v_month;
  if v_used >= v_limit then
    return jsonb_build_object('allowed', false, 'enabled', true, 'plan', w.plan, 'used', v_used, 'limit', v_limit);
  end if;
  insert into public.official_link_clicks (user_id, opportunity_id, month) values (auth.uid(), p_opportunity_id, v_month) on conflict do nothing;
  return jsonb_build_object('allowed', true, 'enabled', true, 'plan', w.plan, 'used', v_used + 1, 'limit', v_limit);
end;
$$;
revoke all on function public.consume_official_link(uuid) from public, anon;
grant execute on function public.consume_official_link(uuid) to authenticated;

create or replace function public.missed_offers_this_month() returns integer
language sql stable security definer set search_path to '' as $$
  with c as (
    select co.id, co.department_code, co.region, coalesce(cp.sectors, '{}') sectors
    from public.company_members m join public.companies co on co.id = m.company_id
    left join public.company_profiles cp on cp.company_id = co.id
    where m.user_id = auth.uid() order by m.created_at limit 1
  )
  select count(*)::int from public.opportunities o, c
  where o.status = 'PUBLISHED' and o.origin = 'EXTERNAL'
    and o.published_at >= date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'
    and (cardinality(c.sectors) = 0 or o.sector_slug = any (c.sectors))
    and (c.region is null or o.region = c.region or o.department_code = c.department_code)
    and not exists (select 1 from public.offer_views v where v.user_id = auth.uid() and v.opportunity_id = o.id);
$$;
revoke all on function public.missed_offers_this_month() from public, anon;
grant execute on function public.missed_offers_this_month() to authenticated;
