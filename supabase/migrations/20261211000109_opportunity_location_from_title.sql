-- Projets d'achat (APProch) : la source donne « 01|02|…|95 » pour un projet national ; seul le premier
-- département (Ain) était gardé. Corrigé à l'import (src/lib/collect/connectors.ts) ; en base, les 1 046
-- offres concernées ont été relocalisées depuis leur titre ou leur acheteur, sinon passées en national
-- (sauvegarde : public.opportunities_dep_backup_20261211).
create or replace function public.infer_location_title(p_title text) returns text language sql stable security definer set search_path to '' as $$
  select coalesce(
    (select d.code from public.departments d where p_title ~ ('^\s*' || d.code || '\s*[–-]') limit 1),
    (select p.department_code from public.places p
      where p.population >= 20000 and length(p.name) >= 4
        and p_title ~* ('\m' || regexp_replace(p.name, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '\M')
        and not exists (select 1 from public.places q where lower(q.name) = lower(p.name) and q.department_code <> p.department_code)
      order by length(p.name) desc, p.population desc limit 1));
$$;
revoke execute on function public.infer_location_title(text) from public, anon, authenticated;

create or replace function public.opportunity_fill_location()
 returns trigger language plpgsql security definer set search_path to '' as $function$
declare r record; v_dep text;
begin
  if new.department_code is null and new.region is null then
    select * into r from public.infer_location(new.title, new.external_buyer_name);
    if found then
      new.department_code := r.department_code;
      new.region := r.region;
    end if;
    -- Ville connue dans le titre (« Bordeaux - … », « 06 – Antibes … ») quand l'acheteur ne la donne pas
    if new.department_code is null then
      v_dep := public.infer_location_title(new.title);
      if v_dep is not null then
        new.department_code := v_dep;
        select d.region into new.region from public.departments d where d.code = v_dep;
      end if;
    end if;
  end if;
  return new;
end;
$function$;
