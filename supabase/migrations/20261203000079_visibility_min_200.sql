-- Minimum 200 entreprises contactées par jour et par campagne (y compris anciens formulaires encore ouverts)
create or replace function public.visibility_boost_min_daily() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.daily_presentations between 1 and 199 then new.daily_presentations := 200; end if;
  return new;
end $$;
drop trigger if exists visibility_boost_min_daily on public.visibility_boosts;
create trigger visibility_boost_min_daily before insert or update of daily_presentations on public.visibility_boosts
  for each row execute function public.visibility_boost_min_daily();
