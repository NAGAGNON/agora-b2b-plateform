-- Page « Évolution » de l'administration : séries temporelles réelles (aucune estimation),
-- regroupées par tranche (heure, jour, semaine ou mois). Réservée au compte de service.
create or replace function public.admin_evolution(p_since timestamptz, p_step interval)
returns table (
  bucket timestamptz,
  inscriptions bigint,
  entreprises bigint,
  visites bigint,
  actifs bigint,
  revenants bigint,
  candidatures bigint,
  messages bigint,
  revenus_cents bigint
)
language sql stable security definer set search_path = '' as $$
  with b as (
    select g as s, g + p_step as e from generate_series(p_since, now(), p_step) g
  ),
  members as (select id, created_at from public.users where not coalesce(is_internal, false) and not coalesce(is_demo, false))
  select
    b.s,
    (select count(*) from members u where u.created_at >= b.s and u.created_at < b.e),
    (select count(*) from public.companies c where c.created_at >= b.s and c.created_at < b.e),
    (select count(distinct p.session_id) from public.page_views_human p where p.created_at >= b.s and p.created_at < b.e),
    (select count(distinct a.user_id) from public.analytics_events a join members u on u.id = a.user_id where a.created_at >= b.s and a.created_at < b.e),
    (select count(distinct a.user_id) from public.analytics_events a join members u on u.id = a.user_id
       where a.created_at >= b.s and a.created_at < b.e and u.created_at < a.created_at - interval '1 day'),
    (select count(*) from public.pipeline_items i where i.created_at >= b.s and i.created_at < b.e),
    (select count(*) from public.messages m where m.created_at >= b.s and m.created_at < b.e),
    (select coalesce(sum(v.amount_paid_cents), 0)::bigint from public.invoices v where v.status = 'paid' and v.created_at >= b.s and v.created_at < b.e)
  from b
  order by b.s
$$;
revoke execute on function public.admin_evolution(timestamptz, interval) from public, anon, authenticated;
