-- Séquence des campagnes de visibilité (méthode lemlist) : premier e-mail, relance à J+3, dernier message à J+7.
-- Une relance réutilise la ligne du destinataire (même campagne, même entreprise) : jamais un nouveau contact.
alter table public.outreach_recipients add column if not exists sequence_step smallint not null default 1;
