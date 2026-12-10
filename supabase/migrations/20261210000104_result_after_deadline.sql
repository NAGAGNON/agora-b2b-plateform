-- Un appel d'offres public ne peut pas être « gagné » ou « perdu » avant sa date limite de réponse :
-- l'acheteur reçoit encore des offres, le résultat ne peut pas être connu (évite les faux « marchés gagnés »).
create or replace function public.pipeline_result_after_deadline()
returns trigger language plpgsql set search_path = '' as $$
declare v_deadline timestamptz; v_origin text;
begin
  if new.stage in ('WON', 'LOST') and new.stage is distinct from old.stage then
    select response_deadline, origin::text into v_deadline, v_origin from public.opportunities where id = new.opportunity_id;
    if v_origin = 'EXTERNAL' and v_deadline is not null and v_deadline > now() then
      raise exception 'Le résultat n''est pas encore connu : l''acheteur reçoit les offres jusqu''au %. On vous le redemandera après cette date.',
        to_char(v_deadline at time zone 'Europe/Paris', 'DD/MM/YYYY') using errcode = '22023';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists pipeline_result_after_deadline on public.pipeline_items;
create trigger pipeline_result_after_deadline before update of stage on public.pipeline_items
  for each row execute function public.pipeline_result_after_deadline();

-- Résultats déjà enregistrés avant la date limite : remis à « réponse envoyée » (rien n'est supprimé, le journal reste).
update public.pipeline_items p set stage = 'RESPONSE_SENT'
  from public.opportunities o
 where o.id = p.opportunity_id and p.stage in ('WON', 'LOST') and o.origin = 'EXTERNAL'
   and o.response_deadline > now() and p.submitted_at is not null;
