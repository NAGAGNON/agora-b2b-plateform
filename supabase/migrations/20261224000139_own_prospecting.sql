-- Prospection de LinkProB2B pour elle-même (accord du fondateur le 24/12/2026) : 30 premiers e-mails par jour ouvré
-- à partir du 4 janvier 2027, à des entreprises jamais contactées, avec un vrai marché ouvert dans leur métier et leur
-- département. Réglage : platform_settings « outreach.own » (absent ou enabled=false : rien n'est préparé).
-- Retour arrière : supprimer own_pick_prospects, les campagnes OWN, puis remettre la contrainte sans 'OWN'.
alter table public.outreach_campaigns drop constraint if exists outreach_campaigns_kind_check;
alter table public.outreach_campaigns add constraint outreach_campaigns_kind_check
  check (kind = any (array['AUTO'::text, 'MANUAL'::text, 'NEED'::text, 'BOOST'::text, 'OWN'::text]));

create or replace function public.own_pick_prospects(p_limit integer, p_per_offer integer default 3)
returns table(prospect_id uuid, email text, opportunity_id uuid, trade text)
language sql stable security definer set search_path = '' as $$
  with rules(trade, naf, inc, exc) as (values
    -- 81.21Z seulement : les autres codes 81.2 sont surtout des ramoneurs et des sociétés de désinsectisation
    ('nettoyage', '^81\.21',
      '\m(nettoyage|proprete|vitrerie|entretien (menager|des locaux|courant des locaux)|menage)\M',
      '\m(voirie|urbaine?|plages?|vetements?|linge|vehicules?|reseaux?|cuves?|graffitis?|hottes?|produits?|materiels?|fournitures?|gobelets?|dechets|espaces naturels|conteneurs|surveillance|animation)\M'),
    ('chauffage', '^43\.22B',
      '\m(maintenance|entretien|depannage|remplacement|exploitation)\M.*\m(chauffage|climatisation|ventilation|cvc|chaufferies?|genie climatique|pompes? a chaleur|installations? thermiques?)\M',
      '\m(rehabilitation|construction|extension|restructuration|performance|logements|etancheite|assainissement|concession|delegation)\M'),
    ('plomberie', '^43\.22A',
      '\m(plomberie|(maintenance|entretien|depannage|remplacement)\M.*\m(chauffage|chaudieres?|chaufferies?|eau chaude sanitaire))\M',
      '\m(transports?|nettoyage|construction|extension|restructuration|performance|concession|delegation)\M'),
    ('electricite', '^43\.21A',
      '\m(electricite|installations? electriques?|eclairage public|courants? (forts?|faibles?))\M',
      '\m(vehicules?|velos?|acheminement|energie|construction|extension|restructuration|performance|tramway|ligne|gazon|espaces verts|concession|delegation|verifications?|controles?|detection|batteries|haute tension|portail|logiciels?|telesurveillance|pompage)\M'),
    ('informatique', '^(62\.|95\.11)',
      '\m(infogerance|maintenance informatique|assistance informatique|materiels? informatiques?|prestations informatiques|logiciels?|site internet|sites? web|developpement d applications?|cybersecurite)\M',
      '\m(impression|photocopieurs?|formation|nationale?|ministere|imagerie|systeme d acquisition)\M'),
    ('voyageurs', '^49\.3',
      '\m(transports? (scolaires?|de voyageurs|d eleves|d enfants|de personnes|collectifs d enfants|occasionnels?)|location d autocars|taxis?)\M',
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
  ), offers as materialized (
    select ru.trade, ru.naf, o.id, o.department_code as dep, o.response_deadline, coalesce(u.n, 0) as used
    from (
      select x.*, regexp_replace(public.fold_text(x.title), '[^a-z0-9]+', ' ', 'g') as t
      from public.opportunities x
      where x.status = 'PUBLISHED' and x.type = 'PUBLIC_TENDER' and x.origin = 'EXTERNAL' and not x.is_demo
        -- Assez de temps pour les trois messages et pour préparer une réponse
        and x.response_deadline > now() + interval '16 days'
        and x.department_code is not null and x.department_code !~ '^9[78]'
        -- Texte repris dans l'e-mail : ni titre ni acheteur tout en capitales (sigles et noms propres illisibles)
        and length(x.title) between 20 and 220
        and length(regexp_replace(x.title, '[^a-zà-ÿ]', '', 'g')) > length(regexp_replace(x.title, '[^A-ZÀ-Þ]', '', 'g'))
        -- Ni référence interne (« 2027_fb_001 »), ni suite de mots en capitales, ni Majuscule À Chaque Mot
        and x.title !~ '_' and x.title !~ '^\W*\d' and x.title !~ '[A-ZÀ-Þ]{4,}\s+[A-ZÀ-Þ]{2,}\s+[A-ZÀ-Þ]{4,}'
        and x.title !~ '\s(De|Des|Du|Et|Pour|Les|Dans|Au|Aux)\s'
        and x.external_buyer_name !~ '^\W*\d' and length(x.external_buyer_name) between 4 and 90
        and (x.external_buyer_name ~ '[a-zà-ÿ]{3}' or public.fold_text(x.external_buyer_name) ~ '^(commune|ville|mairie|departement|communaute|metropole) ')
        -- Intitulé qui cite un autre département que celui de l'annonce : trop incertain pour écrire « près de chez vous »
        and not exists (select 1 from regexp_matches(x.title, '\((\d{2})\)', 'g') m where m[1] <> x.department_code)
    ) o
    join rules ru on o.t ~ ru.inc and o.t !~ ru.exc
      and o.t !~ '\m(fourniture|fournitures|achat|achats|acquisition|etude|etudes|audit|audits|diagnostics?|maitrise d oeuvre|assistance a maitrise|assistance maitrise|formations?|creation|presente? (consultation|marche|accord)|defense)\M'
    left join used u on u.id = o.id
    where coalesce(u.n, 0) < p_per_offer
  ), zones as materialized (
    -- Les campagnes des clients passent d'abord : on ne prend pas les entreprises qu'elles ciblent dans leurs départements
    select array(select jsonb_array_elements_text(v.targeting -> 'departments')) as deps,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'nafs', '[]'))) as nafs,
           array(select jsonb_array_elements_text(coalesce(v.targeting -> 'sectors', '[]'))) as sectors
    from public.visibility_boosts v
    where v.status = 'ACTIVE' and v.target = 'COMPANY' and jsonb_typeof(v.targeting -> 'departments') = 'array'
  ), firms as materialized (
    select p.id, lower(p.email) as email, p.siren, p.sectors, coalesce(nullif(p.naf_code, ''), p.naf_hint) as job,
           public.dep_code(p.postal_code) as dep
    from public.outreach_prospects p
    where p.status = 'ACTIVE' and coalesce(p.email, '') <> '' and p.linkprob2b_company_id is null
      -- Petites et moyennes entreprises dont la taille est connue : le message s'adresse à elles, pas aux grands groupes
      and p.size_range is not null and p.size_range !~ '^(200|250|500|1 000|2 000|5 000|10 000) '
      and p.last_contacted_at is null and not coalesce(p.is_individual_entrepreneur, false)
      and coalesce(nullif(p.naf_code, ''), p.naf_hint) ~ '^(81\.21|43\.2[12]|62\.|95\.11|49\.[34]|52\.29|53\.)'
  ), pairs as (
    select o.trade, o.id as offer, o.response_deadline, f.id, f.email, f.siren,
           row_number() over (partition by o.id order by md5(f.id::text)) + o.used as rk
    from offers o join firms f on f.dep = o.dep and f.job ~ o.naf
    where not exists (select 1 from zones z where f.dep = any (z.deps) and (f.job like any (z.nafs) or coalesce(f.sectors, '{}') && z.sectors))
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
  limit greatest(0, least(p_limit, 100));
$$;
revoke all on function public.own_pick_prospects(integer, integer) from public, anon, authenticated;
grant execute on function public.own_pick_prospects(integer, integer) to service_role;
