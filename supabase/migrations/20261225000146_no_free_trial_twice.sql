-- Plus d'essai Pro sans carte pendant l'offre fondateur : ces membres ont déjà profité du gratuit
-- (décision du fondateur, 25/12). Les essais déjà accordés ne sont pas modifiés.
drop trigger if exists companies_launch_trial on public.companies;
drop function if exists public.companies_launch_trial();

create or replace function public.start_pro_trial(p_company_id uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Essai indisponible' using errcode = 'P0001';
end;
$$;
revoke all on function public.start_pro_trial(uuid) from public, anon;
grant execute on function public.start_pro_trial(uuid) to authenticated;
