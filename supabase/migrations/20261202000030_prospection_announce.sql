-- Annonce de « Ma prospection » (textes validés par le propriétaire le 2/12) :
-- J0 à chaque membre actif avec une entreprise ; J7 seulement s'il n'a ajouté aucun contact ; rien après J14.
create table if not exists public.prospection_announce_sends (
  user_id uuid not null references public.users(id) on delete cascade,
  step text not null check (step in ('J0','J7')),
  sent_at timestamptz not null default now(),
  primary key (user_id, step)
);
alter table public.prospection_announce_sends enable row level security;

create or replace function public.process_prospection_announce(p_limit int default 40)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u record;
  n0 int := 0;
  n7 int := 0;
  v_first text;
begin
  -- J7 d'abord : 7 à 14 jours après J0, entreprise sans aucun contact
  for u in
    select us.id, us.email, us.full_name
      from public.users us
      join public.prospection_announce_sends s on s.user_id = us.id and s.step = 'J0'
     where s.sent_at < now() - interval '7 days' and s.sent_at > now() - interval '14 days'
       and not exists (select 1 from public.prospection_announce_sends x where x.user_id = us.id and x.step = 'J7')
       and us.status = 'ACTIVE' and us.notify_email and coalesce(us.notify_prefs ->> 'product_news', 'true') <> 'false'
       and not exists (select 1 from public.company_members m join public.client_contacts c on c.company_id = m.company_id where m.user_id = us.id)
     limit p_limit
  loop
    v_first := nullif(split_part(trim(u.full_name), ' ', 1), '');
    insert into public.email_outbox (user_id, to_email, template, subject, payload)
    values (u.id, u.email, 'prospection_announce', '5 minutes pour ne plus oublier une relance',
      jsonb_build_object('type', 'prospection_announce', 'title', 'Ne plus oublier une relance',
        'paragraphs', jsonb_build_array(
          'Bonjour' || coalesce(' ' || v_first, '') || ',',
          'Une affaire se gagne souvent à la deuxième ou troisième relance. Le plus dur, c''est d''y penser.',
          'Ajoutez vos 10 prochains prospects dans « Ma prospection » et choisissez une date de relance pour chacun.'),
        'link', '/dashboard/prospection', 'cta', 'Ajouter mes contacts'));
    insert into public.prospection_announce_sends (user_id, step) values (u.id, 'J7');
    n7 := n7 + 1;
  end loop;
  -- J0 : membres actifs rattachés à une entreprise active
  for u in
    select us.id, us.email, us.full_name
      from public.users us
     where us.status = 'ACTIVE' and not us.is_internal and not us.is_demo and us.platform_role = 'USER'
       and us.notify_email and coalesce(us.email, '') <> ''
       and coalesce(us.notify_prefs ->> 'product_news', 'true') <> 'false'
       and exists (select 1 from public.company_members m join public.companies c on c.id = m.company_id where m.user_id = us.id and c.status = 'ACTIVE')
       and not exists (select 1 from public.prospection_announce_sends s where s.user_id = us.id)
     order by us.last_seen_at desc nulls last
     limit greatest(p_limit - n7, 0)
  loop
    v_first := nullif(split_part(trim(u.full_name), ' ', 1), '');
    insert into public.email_outbox (user_id, to_email, template, subject, payload)
    values (u.id, u.email, 'prospection_announce', 'Nouveau sur LinkProB2B : suivez vos prospects au même endroit',
      jsonb_build_object('type', 'prospection_announce', 'title', 'Suivez vos prospects au même endroit',
        'paragraphs', jsonb_build_array(
          'Bonjour' || coalesce(' ' || v_first, '') || ',',
          'Vous trouvez des appels d''offres sur LinkProB2B. Vous pouvez désormais aussi y suivre vos clients et prospects, gratuitement.',
          'Dans « Ma prospection » : importez votre fichier clients (Excel) en un clic, notez où en est chaque contact (à contacter, contacté, intéressé, client) et fixez la date de la prochaine relance pour ne plus en oublier.'),
        'link', '/dashboard/prospection', 'cta', 'Ouvrir Ma prospection'));
    insert into public.prospection_announce_sends (user_id, step) values (u.id, 'J0');
    n0 := n0 + 1;
  end loop;
  return jsonb_build_object('j0', n0, 'j7', n7);
end;
$$;
revoke execute on function public.process_prospection_announce(int) from public, anon, authenticated;
