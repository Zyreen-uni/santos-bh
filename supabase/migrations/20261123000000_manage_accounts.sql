-- Santos Boarding House Management System
-- M29 Manage Accounts in Settings (the human, 2026-11-23). Runs after 20261122000000_qa_testcases.sql.
-- The owner lists the tenant logins, selects one, edits its Status and Tenant Manager, and deletes it:
--   Delete             = make the account inactive (the same as Mark Inactive: the room ends, the manager role ends,
--                        the login stops). Every bill, payment, concern and history log stays. Restore makes it active.
--   Delete Permanently = remove the login and its tenant record for good, only for an account with no history (for
--                        example a test sign-up that never got a room). Any other account is refused.
-- History logs (activity_logs) have no foreign keys, so they never block a delete, and the delete itself is logged.

-- Has this login any record that points at it? Then it cannot be removed without breaking that history.
create function public.account_in_use(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenants t where t.user_id = p_user_id and (
           exists (select 1 from public.room_assignments a where a.tenant_id = t.tenant_id)
        or exists (select 1 from public.monthly_bills b where b.tenant_id = t.tenant_id)
        or exists (select 1 from public.concerns c where c.tenant_id = t.tenant_id)
        or exists (select 1 from public.concern_messages m where m.tenant_id = t.tenant_id)
        or exists (select 1 from public.tenant_manager x where x.tenant_id = t.tenant_id)))
      or exists (select 1 from public.payments p where p.submitted_by = p_user_id or p.verified_by = p_user_id)
      or exists (select 1 from public.utility_bills u where u.entered_by = p_user_id)
      or exists (select 1 from public.concern_messages m where m.author_id = p_user_id);
$$;
revoke execute on function public.account_in_use(uuid) from public, anon, authenticated;

-- The owner's list: every tenant login with its tenant record, current room and whether it can be removed for good.
create function public.account_list()
returns table (user_id uuid, username text, status public.record_status, created_at timestamptz, tenant_id bigint,
               full_name text, contact_number text, email text, room_number text, is_manager boolean, in_use boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Only the owner can manage accounts' using errcode = '42501';
  end if;
  return query
    select p.id, p.username, p.status, p.created_at, t.tenant_id, t.full_name, t.contact_number, t.email,
           (select r.room_number from public.room_assignments a join public.rooms r on r.room_id = a.room_id
             where a.tenant_id = t.tenant_id and a.date_ended is null limit 1),
           exists (select 1 from public.tenant_manager x where x.tenant_id = t.tenant_id),
           public.account_in_use(p.id)
      from public.profiles p
      left join public.tenants t on t.user_id = p.id
     where p.role = 'tenant'
     order by lower(coalesce(t.full_name, p.username));
end $$;
revoke execute on function public.account_list() from public, anon;
grant execute on function public.account_list() to authenticated;

-- Edit Status, Delete (inactive) and Restore (active). Inactive goes through the tenant record, so the usual triggers
-- end the room and the manager role and stop the login. Active brings back the login and the record; the unique rules
-- of M27 refuse it when another active tenant now has the same full name, email or contact number.
create function public.set_account_status(p_user_id uuid, p_status public.record_status) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Only the owner can manage accounts' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id and role = 'tenant') then
    raise exception 'Account not found' using errcode = 'P0002';
  end if;
  update public.tenants set status = p_status where user_id = p_user_id and status <> p_status;
  update public.profiles set status = p_status where id = p_user_id and status <> p_status;
end $$;
revoke execute on function public.set_account_status(uuid, public.record_status) from public, anon;
grant execute on function public.set_account_status(uuid, public.record_status) to authenticated;

-- Delete Permanently: the tenant record and the login go together, in one step, or nothing changes.
create function public.delete_account_permanently(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Only the owner can manage accounts' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id and role = 'tenant') then
    raise exception 'Account not found' using errcode = 'P0002';
  end if;
  if public.account_in_use(p_user_id) then
    raise exception 'This account has history. Use Delete to make it inactive instead.' using errcode = 'P0001';
  end if;
  delete from public.tenants where user_id = p_user_id;
  delete from auth.users where id = p_user_id;  -- the profile and any email codes go with it (on delete cascade)
end $$;
revoke execute on function public.delete_account_permanently(uuid) from public, anon;
grant execute on function public.delete_account_permanently(uuid) to authenticated;
