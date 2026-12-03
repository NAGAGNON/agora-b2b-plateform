-- Campagnes de visibilité : de 200 à 500 entreprises contactées par jour (anciennes valeurs conservées)
alter table public.visibility_boosts drop constraint if exists visibility_boosts_daily_presentations_check;
alter table public.visibility_boosts add constraint visibility_boosts_daily_presentations_check
  check (daily_presentations in (0, 5, 10, 20, 40, 80, 200, 300, 400, 500));

-- Tarif par palier (même grille que l'application) étendu aux nouveaux paliers
do $$
declare d text;
begin
  d := pg_get_functiondef('public.request_visibility_boost(uuid,text,uuid,integer,integer,integer,numeric,jsonb)'::regprocedure);
  d := replace(d, 'when 80 then 13 end', 'when 80 then 13 when 200 then 32.5 when 300 then 48.75 when 400 then 65 when 500 then 81.25 end');
  execute d;
end $$;
