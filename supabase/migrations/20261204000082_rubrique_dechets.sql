-- Rubrique « Déchets et environnement » : « Nettoyage et propreté » ne contient plus que du nettoyage.
insert into public.sectors (slug, label, description, is_pilot_priority, sort_order, is_active)
values ('dechets-environnement', 'Déchets et environnement', 'Collecte, tri, transport et traitement des déchets, déchèteries, compostage, boues.', false, 13, true)
on conflict (slug) do nothing;

with moved as (
  update public.opportunities o set sector_slug = 'dechets-environnement', updated_at = now()
   where o.sector_slug = 'nettoyage-proprete'
     and o.title ~* '(d[eé]chet|ordure|benne|compost|d[eé]ch[eè]ter|collecte|boues|recycl|valoris|broy|encombrant)'
     and o.title !~* '(nettoy|vitr|m[eé]nage|entretien des locaux|propret[eé] des locaux|hygi[eè]ne des locaux)'
  returning o.id)
insert into public.audit_logs (action, entity_type, metadata)
select 'opportunity.sector_dechets', 'opportunity', jsonb_build_object('ids', coalesce(jsonb_agg(id), '[]'::jsonb), 'n', count(*)) from moved;
