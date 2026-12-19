-- Nombre d'entreprises en base par paire « code NAF|département » (ordre de collecte des campagnes).
create or replace function public.prospect_counts_by_naf_dept(p_keys text[])
returns table(k text, n bigint)
language sql stable security definer set search_path to ''
as $$
  select x.k, count(p.id)
    from unnest(p_keys) as x(k)
    left join public.outreach_prospects p
      on p.naf_code = split_part(x.k, '|', 1) and public.dep_code(p.postal_code) = split_part(x.k, '|', 2)
   group by x.k;
$$;
revoke all on function public.prospect_counts_by_naf_dept(text[]) from public, anon, authenticated;
grant execute on function public.prospect_counts_by_naf_dept(text[]) to service_role;
