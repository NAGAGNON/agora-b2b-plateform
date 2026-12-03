-- Une entreprise prospectée n'est pas recontactée (par aucune campagne) avant 90 jours ; jusqu'à 500 par tirage
update public.outreach_settings set min_days_between_contacts = 90;
do $$
declare d text;
begin
  d := pg_get_functiondef('public.boost_pick_prospects'::regproc);
  d := replace(d, 'least(p_limit, 200)', 'least(p_limit, 500)');
  d := replace(d, 'p_min_days integer DEFAULT 7', 'p_min_days integer DEFAULT 90');
  execute d;
end $$;
