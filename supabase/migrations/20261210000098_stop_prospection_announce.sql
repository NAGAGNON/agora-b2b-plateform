-- Annonce « Ma prospection » (« 5 minutes pour ne plus oublier une relance ») retirée le 10/12 :
-- e-mail non essentiel, demande du fondateur. Annonce « Visibilité » désactivée par son réglage.
create or replace function public.process_prospection_announce(p_limit integer default 40) returns jsonb
  language sql security definer set search_path to ''
as $$ select jsonb_build_object('disabled', 'annonce retirée le 10/12 à la demande du fondateur'); $$;
update public.platform_settings set value = '{"enabled": false}' where key = 'visibility_announce';
