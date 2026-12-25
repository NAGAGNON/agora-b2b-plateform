-- Bilan des campagnes de visibilité, client par client, depuis le début : entreprises contactées, vraies visites de
-- la fiche, retours utiles (réponse favorable, question, message, demande de mise en relation) et refus.
-- Lecture seule, réservée au serveur (page Administration > Visibilité). Comptes internes exclus.
create or replace function public.campaign_results()
returns table (company_id uuid, company text, slug text, since date, presented bigint, visits bigint, useful bigint, handled bigint, refused bigint)
language sql
stable
security invoker
set search_path = ''
as $function$
  with camp as (
    select b.company_id as cid, oc.id
      from public.visibility_boosts b
      join public.outreach_campaigns oc on oc.boost_id = b.id
     where b.target = 'COMPANY'
  ),
  r as (
    select camp.cid,
           min(r.created_at)::date as since,
           count(*) as presented,
           count(*) filter (where r.clicked_at is not null) as visits,
           count(*) filter (where r.refused_at is not null) as refused
      from camp
      join public.outreach_recipients r on r.campaign_id = camp.id
     -- Un premier e-mail en échec n'a rien présenté ; une relance en attente ou en échec, si
     where r.sent_at is not null and (r.status <> 'FAILED' or r.sequence_step > 1)
     group by camp.cid
  ),
  k as (
    select cc.company_id as cid, count(*) as useful, count(*) filter (where cc.handled_at is not null) as handled
      from public.company_contacts cc
     where cc.outreach_recipient_id is not null
     group by cc.company_id
  )
  select c.id, c.name, c.slug, r.since, r.presented, r.visits, coalesce(k.useful, 0), coalesce(k.handled, 0), r.refused
    from r
    join public.companies c on c.id = r.cid and not c.is_internal
    left join k on k.cid = r.cid
   order by coalesce(k.useful, 0) desc, r.visits desc, r.presented desc;
$function$;

revoke all on function public.campaign_results() from public, anon, authenticated;
grant execute on function public.campaign_results() to service_role;
