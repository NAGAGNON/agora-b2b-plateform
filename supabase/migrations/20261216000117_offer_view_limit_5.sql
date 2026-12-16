-- Décision du fondateur (16/12) : 5 fiches détaillées par mois en Gratuit (en sommeil avant le lancement payant).
create or replace function public.offer_view_limit(p_plan text) returns integer
language sql immutable set search_path to '' as $$
  select case p_plan when 'BUSINESS' then null when 'PRO' then 100 else 5 end;
$$;
