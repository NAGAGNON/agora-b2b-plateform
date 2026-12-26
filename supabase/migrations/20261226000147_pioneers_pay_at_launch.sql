-- Décision du fondateur (26/12/2026) : les 3 membres « pionniers », à qui le Pro avait été promis jusqu'au
-- 10/02/2027 (e-mail du 12/11/2026), paient comme tout le monde dès le lancement. Rien ne change avant :
-- leur Pro offert s'arrête au moment précis où launch_paid_offer() est appelée. Personne n'est débité.
-- Les anciennes dates sont gardées dans le journal (audit_logs), pour pouvoir revenir en arrière.
create or replace function public.launch_paid_offer(p_ends_at timestamptz default null, p_seats int default 30)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_at timestamptz := now();
  v_grants jsonb;
  v_rewards jsonb;
  v_companies jsonb;
begin
  insert into public.platform_settings (key, value, description) values
    ('billing.free_launch', 'false'::jsonb, 'Phase gratuite'),
    ('billing.credits_enabled', 'true'::jsonb, 'Limites de l''offre Gratuite'),
    ('billing.card_trial', '{"enabled": true, "days": 7}'::jsonb, 'Essai de 7 jours avec carte'),
    ('billing.launched_at', to_jsonb(v_at), 'Date du lancement payant')
  on conflict (key) do update set value = excluded.value, updated_at = now();
  update public.platform_settings set value = value || jsonb_build_object('enabled', false), updated_at = now() where key = 'founder_offer';

  -- Pro offert aux pionniers : sauvegarde des dates, puis fin au lancement
  select jsonb_agg(jsonb_build_object('user_id', g.user_id, 'until', g.until)) into v_grants
    from public.pro_grants g where g.until > v_at;
  select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'pro_until', r.pro_until)) into v_rewards
    from public.pioneer_rewards r where r.pro_until > v_at;
  -- Seulement les entreprises de ces membres, jamais une entreprise abonnée
  select jsonb_agg(jsonb_build_object('company_id', c.id, 'trial_ends_at', c.trial_ends_at)) into v_companies
    from public.companies c
   where c.trial_ends_at > v_at
     and exists (select 1 from public.company_members m join public.pro_grants g on g.user_id = m.user_id where m.company_id = c.id)
     and not exists (select 1 from public.subscriptions s where s.company_id = c.id);

  if coalesce(v_grants, v_rewards, v_companies) is not null then
    insert into public.audit_logs (action, entity_type, metadata)
    values ('billing.pioneers_ended', 'billing', jsonb_build_object('at', v_at, 'grants', v_grants, 'rewards', v_rewards, 'companies', v_companies));
    update public.companies c set trial_ends_at = v_at
     where c.id in (select (x ->> 'company_id')::uuid from jsonb_array_elements(coalesce(v_companies, '[]'::jsonb)) x);
    update public.pro_grants set until = v_at where until > v_at;
    update public.pioneer_rewards set pro_until = v_at where pro_until > v_at;
  end if;

  return jsonb_build_object('launched_at', v_at, 'trials', 0, 'pioneers_ended', jsonb_array_length(coalesce(v_grants, '[]'::jsonb)));
end;
$$;
revoke all on function public.launch_paid_offer(timestamptz, int) from public, anon, authenticated;
grant execute on function public.launch_paid_offer(timestamptz, int) to service_role;
