-- Relances : toujours un texte différent du premier e-mail (demande du fondateur, 04/12).
-- « Faites connaître votre entreprise » : 2e envoi = vraie relance (14 jours d'écart minimum, inchangé).
-- Demande d'avis : le rappel (14 jours après) a désormais son propre texte.

create or replace function public.process_visibility_announce(p_limit integer default 30)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  u record;
  n int := 0;
  v_first text;
  v_rem boolean;
  v_title text;
  v_subject text;
  v_pars jsonb;
begin
  if not coalesce((select (value ->> 'enabled')::boolean from public.platform_settings where key = 'visibility_announce'), false) then
    return jsonb_build_object('inactive', true);
  end if;
  -- Le mardi seulement (heure de Paris)
  if extract(isodow from (now() at time zone 'Europe/Paris')) <> 2 then return jsonb_build_object('envoyees', 0, 'jour', 'pas mardi'); end if;
  for u in
    select us.id, us.email, us.full_name,
           case when not exists (select 1 from public.company_members m join public.companies c on c.id = m.company_id
                                  where m.user_id = us.id and c.status = 'ACTIVE') then 'NO_COMPANY' else 'NO_NEED' end as variant,
           exists (select 1 from public.visibility_announce_sends s where s.user_id = us.id) as reminder
      from public.users us
     where us.status = 'ACTIVE' and not us.is_internal and not us.is_demo and us.platform_role = 'USER'
       and us.notify_email and coalesce(us.email, '') <> ''
       and coalesce(us.notify_prefs ->> 'product_news', 'true') <> 'false'
       and us.created_at < now() - interval '3 days'
       -- Pas d'annonce depuis 14 jours, et deux au plus
       and not exists (select 1 from public.visibility_announce_sends s where s.user_id = us.id and s.sent_at > now() - interval '14 days')
       and (select count(*) from public.visibility_announce_sends s where s.user_id = us.id) < 2
       -- Pas de demande de visibilité déjà faite
       and not exists (select 1 from public.visibility_boosts b join public.company_members m on m.company_id = b.company_id where m.user_id = us.id)
       -- Sans entreprise, ou entreprise sans besoin publié
       and (
         not exists (select 1 from public.company_members m join public.companies c on c.id = m.company_id where m.user_id = us.id and c.status = 'ACTIVE')
         or not exists (select 1 from public.company_members m join public.opportunities o on o.company_id = m.company_id
                         where m.user_id = us.id and o.origin = 'INTERNAL' and o.status in ('PUBLISHED', 'PENDING_REVIEW', 'CLOSED'))
       )
     order by us.last_seen_at desc nulls last
     limit p_limit
  loop
    v_first := nullif(split_part(trim(u.full_name), ' ', 1), '');
    v_rem := u.reminder;
    if u.variant = 'NO_COMPANY' and not v_rem then
      v_subject := 'Nouveau : faites connaître votre entreprise, gratuitement';
      v_title := 'Faites connaître votre entreprise';
      v_pars := jsonb_build_array(
        'Bonjour' || coalesce(' ' || v_first, '') || ',',
        'Nouveau sur LinkProB2B : nous présentons votre entreprise chaque jour à des entreprises de votre métier et de votre région, inscrites sur la plateforme et de notre base.',
        'Il suffit de créer la fiche de votre entreprise (2 minutes) et de cocher « Faire connaître mon entreprise ». C''est offert pendant la phase de lancement.',
        'Vous choisissez à qui vous êtes présenté, et vous suivez les résultats jour après jour dans votre espace.');
    elsif u.variant = 'NO_COMPANY' then
      v_subject := 'Votre fiche entreprise vous attend sur LinkProB2B';
      v_title := 'Il ne manque que votre fiche';
      v_pars := jsonb_build_array(
        'Bonjour' || coalesce(' ' || v_first, '') || ',',
        'Votre compte LinkProB2B est prêt, mais votre entreprise n''a pas encore de fiche : les clients qui cherchent un prestataire ne peuvent donc pas vous trouver.',
        'Nom, métier, ville, une phrase sur ce que vous faites : 2 minutes suffisent. Une fois la fiche créée, vous pouvez demander à être présenté chaque jour à des entreprises susceptibles de faire appel à vous.',
        'C''est notre dernier rappel à ce sujet.');
    elsif not v_rem then
      v_subject := 'Publiez votre besoin : nous le présentons aux bonnes entreprises';
      v_title := 'Trouvez votre prestataire en publiant un besoin';
      v_pars := jsonb_build_array(
        'Bonjour' || coalesce(' ' || v_first, '') || ',',
        'Vous cherchez un prestataire, un fournisseur ou un sous-traitant ? Publiez votre besoin sur LinkProB2B : c''est gratuit et cela prend 2 minutes.',
        'Nous le présentons ensuite aux entreprises du métier et de votre région, inscrites sur la plateforme et de notre base, et vous recevez leurs réponses directement.',
        'Vous suivez jour après jour combien d''entreprises l''ont vu et vous ont répondu.');
    else
      v_subject := 'Un devis à demander ? Laissez les entreprises venir à vous';
      v_title := 'Recevez des propositions sans chercher';
      v_pars := jsonb_build_array(
        'Bonjour' || coalesce(' ' || v_first, '') || ',',
        'Plutôt que d''appeler plusieurs entreprises une par une, décrivez une seule fois ce dont vous avez besoin : travaux, entretien, fournitures, prestation…',
        'Nous le transmettons aux entreprises du bon métier près de chez vous, et leurs réponses arrivent dans votre messagerie LinkProB2B. Vous restez libre de donner suite ou non.',
        'C''est notre dernier rappel à ce sujet.');
    end if;
    insert into public.email_outbox (user_id, to_email, template, subject, payload)
    values (u.id, u.email, 'visibility_announce', v_subject,
      jsonb_build_object('type', 'visibility_announce', 'title', v_title, 'paragraphs', v_pars,
        'link', case when u.variant = 'NO_COMPANY' then '/onboarding/entreprise' else '/publier' end,
        'cta', case when u.variant = 'NO_COMPANY' then 'Créer ma fiche entreprise' else 'Publier mon besoin gratuitement' end));
    insert into public.visibility_announce_sends (user_id, variant) values (u.id, u.variant);
    n := n + 1;
  end loop;
  return jsonb_build_object('envoyees', n);
end;
$function$;

create or replace function public.process_testimonial_requests(p_limit integer default 20)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  u record;
  n int := 0;
  v_reminder boolean;
  v_first text;
begin
  -- Lundi et vendredi seulement (heure de Paris) : jamais plus de deux jours d'envoi par semaine
  if extract(isodow from (now() at time zone 'Europe/Paris')) not in (1, 5) then
    return 0;
  end if;
  for u in
    select us.id, us.email, us.full_name, r.sends
      from public.users us
      left join public.testimonial_requests r on r.user_id = us.id
     where us.status = 'ACTIVE' and not us.is_internal and not us.is_demo and us.platform_role = 'USER'
       and us.notify_email and us.email is not null
       and us.created_at <= now() - interval '5 days'
       and (select count(*) from public.user_visits v where v.user_id = us.id) >= 3
       -- Avis déjà donné : plus jamais de demande
       and not exists (select 1 from public.testimonials t where t.user_id = us.id)
       -- Première demande, ou rappel unique 14 jours après
       and (r.user_id is null or (r.sends = 1 and r.sent_at <= now() - interval '14 days'))
     order by (select count(*) from public.user_visits v where v.user_id = us.id) desc
     limit p_limit
  loop
    v_reminder := u.sends is not null;
    v_first := nullif(split_part(trim(u.full_name), ' ', 1), '');
    insert into public.testimonial_requests as tr (user_id) values (u.id)
      on conflict (user_id) do update set sends = tr.sends + 1, sent_at = now() where tr.sends = 1;
    if found then
      insert into public.email_outbox (user_id, to_email, template, subject, payload)
      values (u.id, u.email, 'testimonial_request',
        case when v_reminder then 'Une seule question sur LinkProB2B' else 'Votre avis sur LinkProB2B (1 minute)' end,
        case when v_reminder then jsonb_build_object(
          'type', 'testimonial_request',
          'title', 'Qu''est-ce qui vous serait le plus utile ?',
          'paragraphs', jsonb_build_array(
            'Bonjour' || coalesce(' ' || v_first, '') || ',',
            'Vous revenez régulièrement sur LinkProB2B, et c''est précisément votre regard qui nous intéresse.',
            'Une note de 1 à 5 étoiles suffit. Et si vous avez 30 secondes de plus : qu''est-ce qui vous ferait gagner du temps, ou qui vous manque aujourd''hui ?',
            'C''est notre dernier message à ce sujet.'),
          'link', '/avis')
        else jsonb_build_object(
          'type', 'testimonial_request',
          'title', 'Votre avis compte pour nous',
          'paragraphs', jsonb_build_array(
            'Bonjour' || coalesce(' ' || v_first, '') || ',',
            'Vous faites partie des membres qui utilisent le plus LinkProB2B : merci !',
            'Accepteriez-vous de lui donner une note sur 5 étoiles, et si vous le souhaitez, un mot sur ce que le site vous apporte ou ce qui vous manque ? Cela prend moins d''une minute et nous aide à l''améliorer.',
            'Si vous le souhaitez, et seulement avec votre accord, votre avis pourra aussi être affiché sur le site pour aider d''autres entreprises à nous découvrir.'),
          'link', '/avis') end);
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$function$;
