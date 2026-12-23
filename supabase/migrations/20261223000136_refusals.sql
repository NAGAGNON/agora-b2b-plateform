-- Un refus n'est pas une réponse pour le client : il était compté dans son bilan (« 1 entreprise vous a répondu »),
-- son tableau de bord, son export et son estimation. Date du refus posée par la base dès que l'événement est
-- enregistré (relève automatique ou contrôle manuel des réponses).
-- Retour arrière : drop trigger outreach_events_refusal, drop function mark_refusal, drop column refused_at.
alter table public.outreach_recipients add column if not exists refused_at timestamptz;

create or replace function public.mark_refusal()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.outreach_recipients set refused_at = coalesce(refused_at, new.created_at, now()) where id = new.recipient_id;
  return new;
end;
$$;
revoke all on function public.mark_refusal() from public, anon, authenticated;

drop trigger if exists outreach_events_refusal on public.outreach_events;
create trigger outreach_events_refusal after insert on public.outreach_events
  for each row when (new.type::text = 'REPLY' and new.recipient_id is not null and new.meta ->> 'kind' = 'NEGATIVE')
  execute function public.mark_refusal();

update public.outreach_recipients r set refused_at = e.at
  from (select recipient_id, min(created_at) as at from public.outreach_events
         where type::text = 'REPLY' and (meta ->> 'kind' = 'NEGATIVE' or meta ->> 'negative' = 'true') and recipient_id is not null group by 1) e
 where e.recipient_id = r.id and r.refused_at is null;
