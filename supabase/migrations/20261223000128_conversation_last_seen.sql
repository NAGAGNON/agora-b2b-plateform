-- Dernière connexion de l'interlocuteur dans la messagerie (demande du fondateur, 20/12/2026).
-- Visible seulement par une personne membre d'une des deux entreprises de la conversation, et seulement
-- pour l'autre entreprise. Les comptes internes (équipe et assistant LinkProB2B) ne sont pas affichés.
create or replace function public.conversations_last_seen(p_conversation_ids uuid[])
returns table (conversation_id uuid, last_seen_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select m.company_id
      from public.company_members m
      join public.users u on u.id = m.user_id
     where m.user_id = (select auth.uid()) and u.status = 'ACTIVE'
  ),
  conv as (
    select c.id,
           case when c.buyer_company_id in (select company_id from mine) then c.supplier_company_id else c.buyer_company_id end as other_id
      from public.conversations c
     where c.id = any (p_conversation_ids[1:200])
       and (c.buyer_company_id in (select company_id from mine) or c.supplier_company_id in (select company_id from mine))
  )
  select conv.id, max(u.last_seen_at)
    from conv
    join public.companies co on co.id = conv.other_id and not co.is_internal
    join public.company_members m on m.company_id = conv.other_id
    join public.users u on u.id = m.user_id and u.status = 'ACTIVE' and not u.is_internal
   group by conv.id
  having max(u.last_seen_at) is not null;
$$;
revoke all on function public.conversations_last_seen(uuid[]) from public, anon;
grant execute on function public.conversations_last_seen(uuid[]) to authenticated;
