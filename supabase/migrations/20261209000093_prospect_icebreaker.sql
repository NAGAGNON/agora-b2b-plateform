-- Méthode lemlist : une première phrase écrite pour chaque destinataire, tirée d'un fait réel lu sur son
-- site public (page d'accueil). Le fait n'est retenu que si l'extrait qui le prouve figure mot pour mot sur la page.
alter table public.outreach_prospects add column if not exists icebreaker text;
alter table public.outreach_prospects add column if not exists icebreaker_quote text;
alter table public.outreach_prospects add column if not exists icebreaker_checked_at timestamptz;
