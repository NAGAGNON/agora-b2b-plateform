-- L'index partiel empêchait « on conflict (boost_id, prospect_id) » : les présentations par e-mail n'étaient jamais comptées.
create unique index if not exists boost_presentations_boost_prospect_uniq on public.boost_presentations (boost_id, prospect_id);
drop index if exists public.boost_presentations_prospect_key;
-- Rattrapage : chaque e-mail de présentation déjà envoyé devient une présentation comptée (à sa date d'envoi).
insert into public.boost_presentations (boost_id, prospect_id, channel, created_at)
select c.boost_id, r.prospect_id, 'PROSPECT', coalesce(r.sent_at, r.updated_at)
  from public.outreach_recipients r join public.outreach_campaigns c on c.id = r.campaign_id
 where c.kind = 'BOOST' and c.boost_id is not null and r.status = 'SENT' and r.prospect_id is not null
on conflict (boost_id, prospect_id) do nothing;
