-- Méthode lemlist : l'e-mail est signé par une personne et cite une réalisation concrète, fournies par le client
-- au lancement de sa campagne (relues par l'équipe avec l'annonce). Rien n'est inventé : sans ces informations,
-- la signature est le nom de l'entreprise et aucune réalisation n'est citée.
alter table public.visibility_boosts add column if not exists ad_signer text;
alter table public.visibility_boosts add column if not exists ad_proof text;
