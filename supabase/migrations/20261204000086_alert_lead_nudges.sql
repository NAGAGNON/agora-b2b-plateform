-- Alertes sans compte : relance tous les 3 jours après confirmation (invitation à créer un compte
-- gratuit), tant que la personne ne s'est ni inscrite ni désinscrite. Colonnes ajoutées seulement.
alter table public.alert_leads add column if not exists last_nudge_at timestamptz;
alter table public.alert_leads add column if not exists nudges_sent int not null default 0;

create or replace function public.alert_leads_due_nudge(p_limit integer default 300)
 returns table(id uuid, email text, token uuid, nudges_sent int, sector_slug text, department_code text, region text, buyer_slug text, buyer_name text)
 language sql stable security definer set search_path to ''
as $$
  select l.id, l.email, l.token, l.nudges_sent, l.sector_slug, l.department_code, l.region, l.buyer_slug, l.buyer_name
    from public.alert_leads l
   where l.status = 'CONFIRMED'
     and coalesce(l.last_nudge_at, l.confirmed_at) < now() - interval '3 days' + interval '1 hour'
     and not exists (select 1 from auth.users u where lower(u.email) = l.email)
     and not exists (select 1 from public.alert_leads o where o.email = l.email and o.id <> l.id
                       and o.last_nudge_at > now() - interval '2 days')
   order by coalesce(l.last_nudge_at, l.confirmed_at)
   limit greatest(0, least(p_limit, 500));
$$;
revoke all on function public.alert_leads_due_nudge(integer) from public, anon, authenticated;
grant execute on function public.alert_leads_due_nudge(integer) to service_role;

-- Compteur admin : abonnés aux alertes sans compte et combien sont devenus inscrits
create or replace function public.alert_leads_stats()
 returns table(total bigint, confirmed bigint, pending bigint, unsubscribed bigint, converted bigint, nudges bigint)
 language sql stable security definer set search_path to ''
as $$
  with e as (select l.email, bool_or(l.status = 'CONFIRMED') c, bool_or(l.status = 'PENDING') p, bool_and(l.status = 'UNSUBSCRIBED') u, sum(l.nudges_sent) n
               from public.alert_leads l group by l.email)
  select count(*), count(*) filter (where c), count(*) filter (where p and not c), count(*) filter (where u),
         count(*) filter (where exists (select 1 from auth.users x where lower(x.email) = e.email)), coalesce(sum(n), 0)::bigint
    from e;
$$;
revoke all on function public.alert_leads_stats() from public, anon, authenticated;
grant execute on function public.alert_leads_stats() to service_role;
