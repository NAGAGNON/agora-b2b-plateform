-- Enregistrer le profil échouait (« permission denied for table company_profiles ») dès que le nom
-- ou la ville changeait : ce déclencheur met à jour company_profiles.updated_at, colonne que les
-- membres n'ont pas le droit de modifier. Il s'exécute désormais avec les droits du propriétaire.
create or replace function public.companies_touch_profile()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if new.name is distinct from old.name or new.city is distinct from old.city then
    update public.company_profiles set updated_at = now() where company_id = new.id;
  end if;
  return new;
end;
$function$;
revoke execute on function public.companies_touch_profile() from public, anon, authenticated;
