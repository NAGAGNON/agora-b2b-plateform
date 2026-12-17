-- Import OpenStreetMap : index sur l'adresse e-mail (évite le dépassement de délai des vérifications de doublons).
create index if not exists outreach_prospects_email_lower_idx on public.outreach_prospects (lower(email)) where email is not null;
create index if not exists outreach_suppressions_value_idx on public.outreach_suppressions (value);
create or replace function public.import_osm_prospects(batch jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_upd int:=0; v_ins_s int:=0; v_ins_e int:=0;
  src text := 'OpenStreetMap (données ouvertes, ODbL)';
  esrc text := 'OpenStreetMap (données ouvertes, ODbL) — adresse publiée pour l''entreprise';
begin
  create temp table _r on commit drop as
  select distinct on (lower(r.e)) r.n, lower(r.e) e, nullif(left(r.s,9),'') siren, r.s siret, r.pc, r.c, r.d, r.w, r.p,
         case when r.sec is null then '{}'::text[] else array[r.sec] end sec
  from jsonb_to_recordset(batch) r(n text, e text, s text, pc text, c text, d text, w text, p text, sec text)
  where not exists (select 1 from outreach_suppressions x where x.value in (lower(r.e), split_part(lower(r.e),'@',2)))
    and not exists (select 1 from outreach_prospects p where lower(p.email)=lower(r.e));
  update outreach_prospects p set email=r.e, email_source=esrc, enrichment_status='FOUND',
    phone=coalesce(p.phone,r.p), website=coalesce(p.website,r.w),
    sectors=case when cardinality(p.sectors)=0 then r.sec else p.sectors end, updated_at=now()
  from _r r where r.siren is not null and p.siren=r.siren and p.email is null and p.status='ACTIVE';
  get diagnostics v_upd = row_count;
  insert into outreach_prospects(name, siren, siret, city, postal_code, department_code, website, email, email_source, phone, source, enrichment_status, sectors)
  select r.n, r.siren, r.siret, r.c, r.pc, r.d, r.w, r.e, esrc, r.p, src, 'FOUND', r.sec from _r r
  where r.siren is not null and not exists (select 1 from outreach_prospects p where p.siren=r.siren)
  on conflict do nothing;
  get diagnostics v_ins_s = row_count;
  insert into outreach_prospects(name, city, postal_code, department_code, website, email, email_source, phone, source, enrichment_status, sectors)
  select r.n, r.c, r.pc, r.d, r.w, r.e, esrc, r.p, src, 'FOUND', r.sec from _r r where r.siren is null
  on conflict do nothing;
  get diagnostics v_ins_e = row_count;
  return jsonb_build_object('updated',v_upd,'new_siren',v_ins_s,'new_nosiren',v_ins_e);
end $$;
revoke all on function public.import_osm_prospects(jsonb) from public, anon, authenticated;
grant execute on function public.import_osm_prospects(jsonb) to service_role;
