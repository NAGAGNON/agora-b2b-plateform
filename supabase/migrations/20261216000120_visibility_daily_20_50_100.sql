-- Campagnes de visibilité : 20, 50 ou 100 entreprises par jour (décision du 16/12, qualité plutôt que volume).
-- L'ancien minimum forcé à 200 (migration 79) annulait ce choix : remplacé par un plafond à 100.
create or replace function public.visibility_boost_min_daily() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.daily_presentations > 100 then new.daily_presentations := 100; end if;
  return new;
end $$;
update public.visibility_boosts set daily_presentations = 20 where target = 'COMPANY' and status = 'ACTIVE' and daily_presentations > 100;
