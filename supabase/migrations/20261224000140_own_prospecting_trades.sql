-- Prospection de LinkProB2B : montée par étapes, de 50 à 300 entreprises par jour ouvré (décision du fondateur, 24/12/2026).
-- Même exigence (un marché ouvert du métier, dans le département), avec plus de métiers : bâtiment, espaces verts,
-- architectes, garages, intérim, sécurité. Retour arrière : rejouer la fonction de la migration 139.
create or replace function public.own_pick_prospects(p_limit integer, p_per_offer integer default 3)
returns table(prospect_id uuid, email text, opportunity_id uuid, trade text)
language sql stable security definer set search_path = '' as $$
  with rules(trade, naf, inc, exc) as (values
    -- 81.21Z seulement : les autres codes 81.2 sont surtout des ramoneurs et des sociétés de désinsectisation
    ('nettoyage', '^81\.21',
      '\m(nettoyage|proprete|vitrerie|entretien (menager|des locaux|courant des locaux)|menage)\M',
      '\m(voirie|urbaine?|plages?|vetements?|linge|vehicules?|reseaux?|cuves?|graffitis?|hottes?|produits?|materiels?|gobelets?|dechets|espaces naturels|conteneurs|surveillance|animation)\M'),
    ('chauffage', '^43\.22B',
      '\m(maintenance|entretien|depannage|remplacement|exploitation)\M.*\m(chauffage|climatisation|ventilation|cvc|chaufferies?|genie climatique|pompes? a chaleur|installations? thermiques?)\M',
      '\m(rehabilitation|construction|extension|restructuration|performance|logements|etancheite|assainissement|concession|delegation)\M'),
    ('plomberie', '^43\.22A',
      '\m(plomberie|(maintenance|entretien|depannage|remplacement)\M.*\m(chauffage|chaudieres?|chaufferies?|eau chaude sanitaire))\M',
      '\m(transports?|nettoyage|construction|extension|restructuration|performance|concession|delegation)\M'),
    ('electricite', '^43\.21A',
      '\m(electricite|installations? electriques?|eclairage public|courants? (forts?|faibles?))\M',
      '\m(vehicules?|velos?|acheminement|energie|construction|extension|restructuration|performance|tramway|ligne|gazon|espaces verts|concession|delegation|verifications?|controles?|detection|batteries|haute tension|portail|logiciels?|telesurveillance|pompage)\M'),
    ('menuiserie', '^43\.32A',
      '\m(menuiseries?|fenetres?|volets?|huisseries?)\M',
      '\m(metalliques?|aluminium|serrurerie|construction|concession|delegation|roulants?|ascenseurs?|automatiques?|orgues?|portails?)\M'),
    ('serrurerie', '^43\.32B',
      '\m(serrurerie|metallerie|ferronnerie|menuiseries? (exterieures? )?(metalliques?|aluminium))\M',
      '\m(construction|concession|delegation)\M'),
    ('couverture', '^43\.91B',
      '\m(couvertures?|toitures?|zinguerie)\M',
      '\m(construction|assurances?|risques?|sociale|sante|mobile|reseau|telephon\w*|photo\w*|video|medi\w*|ombrieres?|solaires?|toitures? vegetalisees?|terrains?|courts?|piscines?|silos?|bassins?|lagunes?|concession|delegation)\M'),
    ('charpente', '^43\.91A', '\m(charpentes?|ossature bois)\M', '\m(construction|metalliques?|concession|delegation)\M'),
    ('maconnerie', '^43\.99C',
      '\m(maconnerie|gros oeuvre|pierres? de taille)\M',
      '\m(construction|concession|delegation|cimetieres?|reprises? de concessions?)\M'),
    ('platrerie', '^43\.31', '\m(platrerie|cloisons?|cloisonnement|doublages?|faux plafonds?|plafonds suspendus)\M', '\m(construction|concession|delegation|mobiles?)\M'),
    ('peinture', '^43\.34',
      '\m(peintures?|ravalements?)\M',
      '\m(construction|routieres?|signalisation|marquages?|horizontale|oeuvres|tableaux|musees?|collections?|carrosserie|concession|delegation|produits?)\M'),
    ('sols', '^43\.33', '\m(carrelages?|faience|revetements? de sols?|sols (souples?|durs?)|parquets?)\M', '\m(construction|sportifs?|terrains?|aires? de jeux|concession|delegation)\M'),
    ('isolation', '^43\.29A', '\m(isolation|calorifugeage|flocage)\M', '\m(construction|concession|delegation)\M'),
    ('paysage', '^81\.30',
      '\m(espaces verts|tontes?|elagages?|amenagements? paysagers?|tailles? (de|des) (haies|arbres|arbustes)|fauchages?|debroussaillage)\M',
      '\m(materiels?|tondeuses?|tracteurs?|vegetaux|plants?|concession|delegation|construction)\M'),
    ('garage', '^45\.20',
      '\m(entretien|maintenance|reparations?|carrosserie)\M.*\m(vehicules?|poids lourds|parc automobile|flotte automobile)\M',
      '\m(locations?|lavage|nettoyage|bornes?|incendie|aeriens?|ferroviaires?|bateaux|velos?|fourriere|enlevement|pieces)\M'),
    ('architecte', '^71\.11',
      '\m(maitrise d oeuvre|missions? d architecte|concours d architecture)\M.*\m(ecoles?|colleges?|lycees?|scolaires?|gymnases?|mairies?|hotel de ville|logements?|creches?|maisons?|eglises?|mediatheques?|bibliotheques?|batiments?|salles?|cantines?)\M',
      '\m(voiries?|vrd|reseaux?|hydraulique|assainissement|eaux?|eau potable|routes?|routieres?|ponts?|ouvrages? d art|paysag\w*|informatique|scenograph\w*|station|barrages?|berges?|cours d eau|digues?|parkings?|stationnement|pistes?|cyclables?|desamiantage|demolition|dechets|photovoltaiques?|chaleur|chaufferies?|chauffage|eclairage|electri\w*|fibre|urbaines?|espaces publics|place|rue|bourg|centre ville|geotechnique|zac|conception realisation)\M'),
    ('interim', '^78\.20', '\m(interim|interimaires?|travail temporaire|personnels? temporaires?)\M', '\m(directeur|management|logiciels?|medica\w*|medecins?|infirmier\w*|soignant\w*)\M'),
    ('securite', '^80\.10',
      '\m(gardiennage|agents? de securite|securite privee|surveillance humaine|ssiap|securite incendie et assistance)\M',
      '\m(videosurveillance|telesurveillance|videoprotection|materiels?|equipements?|travaux|animaux)\M'),
    -- Entretien et assistance informatiques d'un côté, sites et logiciels de l'autre : ce ne sont pas les mêmes entreprises
    ('informatique', '^(62\.0[239]|95\.11)',
      '\m(infogerance|(maintenance|assistance|support|prestations) informatiques?|materiels? informatiques?|cybersecurite)\M',
      '\m(impression|photocopieurs?|nationale?|ministere|imagerie|systeme d acquisition|controle qualite)\M'),
    ('web', '^62\.01', '\m(site internet|sites? web|developpement d applications?|applications? (web|mobiles?))\M', '\m(nationale?|ministere|imagerie|controle qualite)\M'),
    ('voyageurs', '^49\.3',
      '\m(transports? (scolaires?|de voyageurs|d eleves|d enfants|de personnes|collectifs d enfants|occasionnels?)|locations? d autocars|taxis?)\M',
      '\m(cartes|controle|systeme de qualification)\M'),
    ('fret', '^(49\.41|52\.29|53\.)',
      '\m(transports? de (marchandises|materiels?|colis|documents)|messagerie|livraison de colis|coursiers?)\M',
      '\m(scolaires?|electronique)\M'),
    ('demenagement', '^49\.42', '\m(demenagements?|transferts? de mobilier)\M', '\m(panneaux|expulsion)\M')
  ), used as materialized (
    select ro.opportunity_id as id, count(*) as n
    from public.outreach_recipient_opportunities ro
    join public.outreach_recipients r on r.id = ro.recipient_id
    join public.outreach_campaigns c on c.id = r.campaign_id and c.kind = 'OWN'
    group by 1
  ), open_offers as materialized (
      select x.id, x.department_code as dep, x.response_deadline, regexp_replace(public.fold_text(x.title), '[^a-z0-9]+', ' ', 'g') as t
      from public.opportunities x
      where x.status = 'PUBLISHED' and x.type = 'PUBLIC_TENDER' and x.origin = 'EXTERNAL' and not x.is_demo
        -- Assez de temps pour les trois messages et pour préparer une réponse
        and x.response_deadline > now() + interval '16 days'
        and x.department_code is not null and x.department_code !~ '^9[78]'
        -- Texte repris dans l'e-mail : ni titre ni acheteur tout en capitales (sigles et noms propres illisibles)
        and length(x.title) between 20 and 160
        and length(regexp_replace(x.title, '[^a-zà-ÿ]', '', 'g')) > length(regexp_replace(x.title, '[^A-ZÀ-Þ]', '', 'g'))
        -- Ni référence interne (« 2027_fb_001 »), ni suite de mots en capitales, ni Majuscule À Chaque Mot
        and x.title !~ '_' and x.title !~ '^\W*\d' and x.title !~ '[A-ZÀ-Þ]{4,}\s+[A-ZÀ-Þ]{2,}\s+[A-ZÀ-Þ]{4,}'
        and x.title !~ '\s(De|Des|Du|Et|Pour|Les|Dans|Au|Aux)\s'
        and (x.external_buyer_name !~ '[a-zà-ÿ]{3}' or x.external_buyer_name !~ '[A-ZÀ-Þ]{4,}\s+[A-ZÀ-Þ]{4,}')
        and x.external_buyer_name !~* '^(sid|cma|cnfpt|esid|usid)\M'
        and x.external_buyer_name !~ '^\W*\d' and length(x.external_buyer_name) between 4 and 90
        and (x.external_buyer_name ~ '[a-zà-ÿ]{3}' or public.fold_text(x.external_buyer_name) ~ '^(commune|ville|mairie|departement|communaute|metropole) ')
        -- Intitulé qui cite un autre département que celui de l'annonce : trop incertain pour écrire « près de chez vous »
        and not exists (select 1 from regexp_matches(x.title, '\((\d{2})\)', 'g') m where m[1] <> x.department_code)
  ), offers as materialized (
    -- Métier par métier (et non annonce par annonce) : chaque expression n'est préparée qu'une fois, dix fois plus rapide
    select ru.trade, o.id, o.dep, o.response_deadline, coalesce(u.n, 0) as used
    from rules ru cross join lateral (select * from open_offers oo where oo.t ~ ru.inc and oo.t !~ ru.exc offset 0) o
    left join used u on u.id = o.id
    where coalesce(u.n, 0) < p_per_offer
      and o.t !~ '\m(fourniture|fournitures|achat|achats|acquisition|formations?|presente? (consultation|marche|accord)|defense)\M'
      and (ru.trade = 'architecte' or o.t !~ '\m(etudes?|audits?|diagnostics?|maitrise d oeuvre|assistance a maitrise|assistance maitrise|creation)\M')
  ), zones as materialized (
    -- Les campagnes des clients passent d'abord : on ne prend pas les entreprises qu'elles ciblent dans leurs départements
    select array(select jsonb_array_elements_text(v.targeting -> 'departments')) as deps,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'nafs', '[]'))) as nafs,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'sectors', '[]'))) as sectors
    from public.visibility_boosts v
    where v.status = 'ACTIVE' and v.target = 'COMPANY' and jsonb_typeof(v.targeting -> 'departments') = 'array'
  ), firms as materialized (
    select p.id, lower(p.email) as email, p.siren, p.sectors, coalesce(nullif(p.naf_code, ''), p.naf_hint) as job,
           public.dep_code(p.postal_code) as dep, p.name
    from public.outreach_prospects p
    where p.status = 'ACTIVE' and coalesce(p.email, '') <> '' and p.linkprob2b_company_id is null
      -- Petites et moyennes entreprises dont la taille est connue : le message s'adresse à elles, pas aux grands groupes
      and p.size_range is not null and p.size_range !~ '^(200|250|500|1 000|2 000|5 000|10 000) '
      and p.last_contacted_at is null and not coalesce(p.is_individual_entrepreneur, false)
      and coalesce(nullif(p.naf_code, ''), p.naf_hint) ~ '^(81\.[23]|43\.[239]|45\.20|71\.11|78\.20|80\.10|62\.|95\.11|49\.[34]|52\.29|53\.)'
  ), crafts as materialized (
    select ru.trade, f.* from rules ru cross join lateral (select * from firms ff where ff.job ~ ru.naf offset 0) f
  ), pairs as (
    select o.trade, o.id as offer, o.response_deadline, f.id, f.email, f.siren,
           row_number() over (partition by o.id, o.trade order by md5(f.id::text)) + o.used as rk
    from offers o join crafts f on f.dep = o.dep and f.trade = o.trade
    -- Même code d'activité, autre métier : ramoneurs et désinsectiseurs, vendeurs de poêles et de piscines
    where not (o.trade = 'nettoyage' and public.fold_text(f.name) ~ '\m(ramon\w*|chemin\w*|air|termites?|nuisibles?|3d)\M')
      and not (o.trade in ('chauffage', 'plomberie') and public.fold_text(f.name) ~ '\m(feux?|flammes?|poeles?|chemin\w*|atres?|foyers?|inserts?|piscines?|spas?|ramon\w*)\M')
      and not exists (select 1 from zones z where f.dep = any (z.deps) and (f.job like any (z.nafs) or coalesce(f.sectors, '{}') && z.sectors))
      and not exists (select 1 from public.outreach_recipients r where r.prospect_id = f.id)
      and not exists (select 1 from public.outreach_recipients r where r.email = f.email)
      and not exists (select 1 from public.outreach_suppressions s where (s.kind = 'EMAIL' and s.value = f.email) or (s.kind = 'DOMAIN' and s.value = split_part(f.email, '@', 2)) or (s.kind = 'SIREN' and s.value = f.siren))
      and not exists (select 1 from public.users u where lower(u.email) = f.email)
  ), one as (
    -- Une seule annonce par entreprise et une seule entreprise par adresse
    select distinct on (x.email) x.* from (select distinct on (id) * from pairs where rk <= p_per_offer order by id, rk, response_deadline) x order by x.email, x.rk
  )
  -- Tour à tour entre les métiers, pour ne pas écrire qu'aux chauffagistes (les plus nombreux de la base)
  select one.id, one.email, one.offer, one.trade from one
  -- et d'abord les marchés qui laissent au moins 25 jours pour répondre
  order by row_number() over (partition by one.trade order by one.response_deadline < now() + interval '25 days', one.rk, one.response_deadline, one.id), one.trade
  limit greatest(0, least(p_limit, 300));
$$;
revoke all on function public.own_pick_prospects(integer, integer) from public, anon, authenticated;
grant execute on function public.own_pick_prospects(integer, integer) to service_role;
