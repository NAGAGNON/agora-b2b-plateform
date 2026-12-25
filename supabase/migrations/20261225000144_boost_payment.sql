-- Paiement en ligne d'une campagne de visibilité : la demande en attente (PENDING) démarre quand elle est réglée.
alter table public.visibility_boosts
  add column if not exists stripe_session_id text,
  add column if not exists paid_at timestamptz;

/** Démarre une campagne en attente. Réservé au serveur : appelé après un paiement confirmé par Stripe,
 *  ou sans paiement quand le prix est nul (présentations incluses dans l'abonnement). */
create or replace function public.start_paid_boost(p_id uuid, p_paid boolean)
returns boolean
language plpgsql security definer set search_path to ''
as $function$
declare b record;
begin
  select * into b from public.visibility_boosts where id = p_id for update;
  if b.id is null or b.status <> 'PENDING' then return false; end if;
  if not p_paid and b.price_ht >= 0.5 then raise exception 'Paiement requis' using errcode = 'P0001'; end if;
  update public.visibility_boosts
     set status = 'ACTIVE', starts_at = now(), ends_at = now() + make_interval(days => b.duration_days),
         featured_until = case when b.featured_days > 0 then now() + make_interval(days => b.featured_days) end,
         reviewed_at = now(), paid_at = case when p_paid then now() end,
         note = case when p_paid then 'Démarrée après paiement' else 'Démarrée : incluse dans l''abonnement' end
   where id = p_id;
  insert into public.audit_logs (action, entity_type, entity_id, metadata)
  values ('visibility.started_paid', 'company', b.company_id, jsonb_build_object('boost_id', p_id, 'price_ht', b.price_ht, 'paid', p_paid));
  return true;
end;
$function$;

revoke all on function public.start_paid_boost(uuid, boolean) from public, anon, authenticated;
grant execute on function public.start_paid_boost(uuid, boolean) to service_role;
