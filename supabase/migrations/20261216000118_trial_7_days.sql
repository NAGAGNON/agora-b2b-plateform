-- Essai Pro : 7 jours partout (décision du 16/12), au lieu de 14.
do $$
declare f text;
begin
  foreach f in array array['public.start_pro_trial(uuid)', 'public.companies_launch_trial()'] loop
    execute replace(replace(pg_get_functiondef(f::regprocedure), '''14 days''', '''7 days'''), '''days'', 14', '''days'', 7');
  end loop;
end $$;
