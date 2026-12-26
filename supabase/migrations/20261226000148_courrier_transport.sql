-- Courrier, colis et services postaux : dans « Transport et logistique », ni dans « Télécoms » (code officiel 641,
-- confondu avec la téléphonie), ni dans « Déchets » (à cause du mot « collecte »). Même règle que src/lib/collect/classify.ts.
-- Aucune notification : seuls les changements de statut en envoient. L'ancien métier est gardé dans audit_logs.
with rule as (
  select '\m(impression|[ée]ditions?|[ée]ditique|num[ée]risation|logiciels?|progiciels?|solutions?|mat[ée]riels?|[ée]quipements?|mobiliers?|machines?)\M|remise des (offres|plis|candidatures|dossiers)' as non,
         '\m(services? posta(l|ux)|coursiers?|transports? des? sacoches)\M|\msacoches?\M.{0,25}\mcourriers?\M|\m(collecte|remise|acheminement|transports?|affranchissement)\M.{0,60}\mcourriers?\M|\mcourriers?\M.{0,60}\m(collecte|remise|affranchissement)\M|\m(collecte|remise)\M.{0,40}\maffranchissement\M|\maffranchissement\M.{0,40}\m(collecte|remise)\M' as oui
), old as (
  select o.id, o.sector_slug from public.opportunities o, rule
   where o.origin = 'EXTERNAL'
     and ((o.sector_slug = 'telecoms' and o.cpv_codes[1] like '641%')
       or ((o.sector_slug is null or o.sector_slug = 'dechets-environnement') and coalesce(cardinality(o.cpv_codes), 0) = 0
           and o.title ~* rule.oui and o.title !~* rule.non))
), moved as (
  update public.opportunities o set sector_slug = 'transport-logistique' from old where o.id = old.id returning o.id
), old_awards as (
  select a.idweb, a.sector_slug from public.awards a, rule
   where (a.sector_slug is null or a.sector_slug in ('dechets-environnement', 'nettoyage-proprete', 'telecoms'))
     and a.title ~* rule.oui and a.title !~* rule.non
), moved_awards as (
  update public.awards a set sector_slug = 'transport-logistique' from old_awards where a.idweb = old_awards.idweb returning a.idweb
)
insert into public.audit_logs (action, entity_type, metadata)
select 'opportunity.sector_courrier', 'opportunity', jsonb_build_object(
  'n', (select count(*) from moved),
  'avant', (select coalesce(jsonb_object_agg(id, coalesce(sector_slug, '')), '{}'::jsonb) from old),
  'n_resultats', (select count(*) from moved_awards),
  'resultats_avant', (select coalesce(jsonb_object_agg(idweb, coalesce(sector_slug, '')), '{}'::jsonb) from old_awards));
