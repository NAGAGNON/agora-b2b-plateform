-- Plusieurs campagnes de visibilité en même temps pour une entreprise, à condition que leur ciblage soit
-- différent (ex. une campagne « BTP », une autre « nettoyage »). Même ciblage : toujours une seule à la fois.
drop index if exists public.visibility_boosts_one_live;
create unique index if not exists visibility_boosts_one_live_per_target on public.visibility_boosts
  (company_id, coalesce(opportunity_id, '00000000-0000-0000-0000-000000000000'::uuid), md5(targeting::text))
  where status in ('PENDING', 'ACTIVE');
