-- Quota de fiches détaillées par mois (décision du fondateur du 16/12) :
-- Gratuit 10, Pro 100, Business illimité. Une offre rouverte dans le mois ne compte qu'une fois.
-- Inactif tant que « billing.credits_enabled » est faux (avant le lancement payant : tout reste ouvert).
create table if not exists public.offer_views (
  user_id uuid not null references public.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  month date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, month, opportunity_id)
);
alter table public.offer_views enable row level security;
revoke all on public.offer_views from anon, authenticated;
create index if not exists offer_views_opportunity_idx on public.offer_views (opportunity_id);

create or replace function public.offer_view_limit(p_plan text) returns integer
language sql immutable set search_path to '' as $$
  select case p_plan when 'BUSINESS' then null when 'PRO' then 100 else 10 end;
$$;

create or replace function public.consume_offer_view(p_opportunity_id uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_month date := (date_trunc('month', now() at time zone 'Europe/Paris'))::date;
        w public.credit_wallets; v_limit integer; v_used integer;
begin
  if auth.uid() is null then return jsonb_build_object('allowed', true); end if;
  if not public.credits_enabled() then return jsonb_build_object('allowed', true, 'enabled', false); end if;
  w := public.credit_wallet_refresh(auth.uid());
  v_limit := public.offer_view_limit(w.plan);
  select count(*) into v_used from public.offer_views where user_id = auth.uid() and month = v_month;
  if exists (select 1 from public.offer_views where user_id = auth.uid() and month = v_month and opportunity_id = p_opportunity_id)
     or v_limit is null then
    if v_limit is null then
      insert into public.offer_views (user_id, opportunity_id, month) values (auth.uid(), p_opportunity_id, v_month) on conflict do nothing;
    end if;
    return jsonb_build_object('allowed', true, 'enabled', true, 'plan', w.plan, 'used', v_used, 'limit', v_limit);
  end if;
  if v_used >= v_limit then
    return jsonb_build_object('allowed', false, 'enabled', true, 'plan', w.plan, 'used', v_used, 'limit', v_limit);
  end if;
  insert into public.offer_views (user_id, opportunity_id, month) values (auth.uid(), p_opportunity_id, v_month) on conflict do nothing;
  return jsonb_build_object('allowed', true, 'enabled', true, 'plan', w.plan, 'used', v_used + 1, 'limit', v_limit);
end;
$$;
revoke all on function public.consume_offer_view(uuid) from public, anon;
grant execute on function public.consume_offer_view(uuid) to authenticated;
