-- Annonces republiées (date corrigée) ou parues au BOAMP et au journal européen : une seule version visible.
-- Même acheteur + même titre, toutes deux ouvertes : la plus récente reste, les autres sont archivées
-- comme doublons (duplicate_of), jamais supprimées. Une offre déjà suivie par une entreprise n'est pas touchée.
-- Chaque archivage est noté dans opportunity_duplicate_log pour pouvoir tout remettre.

create table if not exists public.opportunity_duplicate_log (
  opportunity_id uuid primary key,
  kept_id uuid not null,
  previous_status public.opportunity_status not null,
  archived_at timestamptz not null default now()
);
alter table public.opportunity_duplicate_log enable row level security;
revoke all on public.opportunity_duplicate_log from anon, authenticated;

create or replace function public.archive_republished_duplicates()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  with open as (
    select id, buyer_key, lower(regexp_replace(title, '\W', '', 'g')) as t, published_at, response_deadline, created_at, status
    from opportunities
    where origin = 'EXTERNAL' and status = 'PUBLISHED' and duplicate_of is null and buyer_key is not null
      and response_deadline > now()
  ),
  ranked as (
    select o.*, first_value(id) over w as kept, row_number() over w as rn
    from open o
    window w as (partition by buyer_key, t order by published_at desc nulls last, response_deadline desc nulls last, created_at desc)
  ),
  todo as (
    select r.id, r.kept, r.status from ranked r
    where r.rn > 1
      and not exists (select 1 from pipeline_items p where p.opportunity_id = r.id)
  ),
  logged as (
    insert into opportunity_duplicate_log (opportunity_id, kept_id, previous_status)
    select id, kept, status from todo
    on conflict (opportunity_id) do nothing
    returning opportunity_id, kept_id
  )
  update opportunities o set status = 'ARCHIVED', duplicate_of = l.kept_id, updated_at = now()
  from logged l where o.id = l.opportunity_id;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.archive_republished_duplicates() from public, anon, authenticated;
