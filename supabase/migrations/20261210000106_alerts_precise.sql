-- Alertes plus précises pour tous (actuels et futurs) :
-- 1. Plus d'élargissement automatique à toute la région : une alerte reste sur son département
--    (une offre du 22 ou du 29 n'a rien à faire dans l'alerte d'un nettoyeur d'Ille-et-Vilaine).
create or replace function public.widen_sparse_alerts()
returns int language sql security definer set search_path = '' as $$ select 0 $$;
revoke all on function public.widen_sparse_alerts() from public, anon, authenticated;
grant execute on function public.widen_sparse_alerts() to service_role;

update public.alerts
   set widen_region = null,
       name = left(regexp_replace(name, ' \+ région .*$', ''), 120)
 where widen_region is not null;

-- 2. Alerte sans département : celui de l'entreprise (hors métiers exercés à distance)
update public.alerts a
   set department_code = c.department_code
  from public.company_members m join public.companies c on c.id = m.company_id
 where m.user_id = a.user_id and a.is_active and a.department_code is null and a.region is null and a.place_slug is null
   and c.department_code is not null and coalesce(cardinality(a.buyer_terms), 0) = 0
   and coalesce(a.sector_slug, '') not in ('informatique', 'cybersecurite', 'conseil', 'formation', 'ingenierie-etudes', 'communication-evenementiel', 'assurances-finance', 'services-aux-entreprises');

-- 3. Alerte sans métier : le secteur de l'entreprise quand elle n'en a qu'un
update public.alerts a
   set sector_slug = cp.sectors[1]
  from public.company_members m join public.company_profiles cp on cp.company_id = m.company_id
 where m.user_id = a.user_id and a.is_active and a.sector_slug is null and cardinality(cp.sectors) = 1
   and coalesce(cardinality(a.buyer_terms), 0) = 0;

-- 2 bis. Alerte sur toute une région alors que l'entreprise est implantée dans un de ses départements :
--        son département (même exclusion des métiers exercés à distance)
update public.alerts a
   set department_code = c.department_code, region = null
  from public.company_members m join public.companies c on c.id = m.company_id
 where m.user_id = a.user_id and a.is_active and a.department_code is null and a.region is not null
   and c.department_code is not null and c.region = a.region and coalesce(cardinality(a.buyer_terms), 0) = 0
   and coalesce(a.sector_slug, '') not in ('informatique', 'cybersecurite', 'conseil', 'formation', 'ingenierie-etudes', 'communication-evenementiel', 'assurances-finance', 'services-aux-entreprises');

-- 4. Alertes sans mots du métier : mots tirés des compétences de la fiche entreprise (même catalogue que
--    l'alerte créée à l'inscription), calculés une fois pour les alertes existantes.
update public.alerts set match_terms = array['installateurs de panneaux solaires','panneaux solaires','photovoltaique'] where id = '7fb1bad6-27c0-4d10-847f-0b0161adf9f5' and cardinality(coalesce(match_terms,'{}')) = 0;
update public.alerts set match_terms = array['evenementiel','organisation d''evenements','organisation de salons','seminaire','congres'] where id in ('8b137a87-a3e0-43db-a653-3a687548832a','3926a3df-af71-4e20-871e-e4d15671273c') and cardinality(coalesce(match_terms,'{}')) = 0;
update public.alerts set sector_slug = 'maintenance-industrielle', match_terms = array['mecanique','maintenance preventive','maintenance curative','hydraulique','pneumatique','compresseurs','air comprime','levage','ponts roulants','palans','chariots elevateurs','manutention','equipements de cuisine','chambres froides','frigorifique','atelier mecanique','metrologie','verifications periodiques','etalonnage','portes automatiques','portails','barrieres automatiques','rideaux metalliques'] where id = 'ad8ea8e2-4199-4009-9e60-3d40b148f34f' and cardinality(coalesce(match_terms,'{}')) = 0;
update public.alerts set match_terms = array['deratisation','desinsectisation','desinfection','depigeonnage','anti-pigeons','punaises de lit','cafards','blattes','nids de guepes','frelons','rats','souris','nuisibles'] where id = 'b1277b4b-d287-4e40-938d-6e949bebe946' and cardinality(coalesce(match_terms,'{}')) = 0;
update public.alerts set match_terms = array['transport de personnes','transport scolaire','transport de voyageurs','autocars'] where id = '7214e0ad-1e90-4d03-980e-b2ac4ae676d3' and cardinality(coalesce(match_terms,'{}')) = 0;
update public.alerts set match_terms = array['transport de marchandises','messagerie','fret','livraison','location de vehicules','vehicules utilitaires'] where id = '4b244a4d-da6d-49da-9797-2e837cd4339d' and cardinality(coalesce(match_terms,'{}')) = 0;
update public.alerts set match_terms = array['cybersecurite','securite informatique','securite des systemes d''information'] where id = '3790a4fe-45de-4f84-b4b7-16f28fb57d0f' and cardinality(coalesce(match_terms,'{}')) = 0;
update public.alerts set match_terms = array['developpement de logiciel','developpement d''application','developpement web','application mobile','application web','progiciel','solution logicielle','site internet','sites internet','site web','portail web','infogerance','support utilisateurs','maintenance informatique','assistance informatique','tierce maintenance applicative','integration erp'] where id = '3682b4e3-4d32-4fcc-9a97-84060bb0f994' and cardinality(coalesce(match_terms,'{}')) = 0;
