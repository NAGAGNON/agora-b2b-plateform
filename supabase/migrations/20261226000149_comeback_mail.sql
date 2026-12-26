-- Message du 7 janvier aux inscrits qu'on n'a pas revus : une seule fois par personne (clé user_id + occasion)
alter table public.greetings drop constraint if exists greetings_occasion_check;
alter table public.greetings add constraint greetings_occasion_check check (occasion in ('noel-2026', 'nouvel-an-2027', 'retour-2027-01'));
