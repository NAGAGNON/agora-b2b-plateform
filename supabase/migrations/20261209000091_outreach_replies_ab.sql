-- Méthode lemlist : arrêt de la séquence dès qu'une entreprise répond, test de deux versions d'objet.
alter table public.outreach_recipients add column if not exists replied_at timestamptz;
alter table public.outreach_recipients add column if not exists variant smallint;
create index if not exists outreach_recipients_email_sent_idx on public.outreach_recipients (lower(email)) where sent_at is not null;
alter table public.outreach_events drop constraint if exists outreach_events_type_check;
alter table public.outreach_events add constraint outreach_events_type_check check (type in (
  'PREPARED', 'SENT', 'SIMULATED', 'FAILED', 'OPEN', 'CLICK', 'LANDING_VIEW', 'OPPORTUNITY_VIEW', 'SIGNUP', 'CONVERSION',
  'UNSUBSCRIBE', 'GATE_VIEW', 'GATE_SIGNUP_CLICK', 'GATE_LOGIN_CLICK', 'LOGIN', 'OFFER_ACCESS', 'REPLY', 'AUTO_REPLY'
));
