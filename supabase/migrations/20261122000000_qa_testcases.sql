-- Santos Boarding House Management System
-- M28 Match the QA test case file "TestCase 1 - revised.xlsx" (the human, 2026-11-22). Runs after
-- 20261121000200_registered_tenants.sql.
-- 1. Add Tenant works both ways: the owner picks a tenant who registered (assign_registered_tenant, M27) or types a
--    new tenant's full name and contact number (add_tenant, back from 20261023000000_room_rules.sql). A typed tenant
--    has no login; the owner makes one with Create Login on the tenant profile (api/admin/accounts.ts).
--    The unique indexes of M27 still refuse a full name or contact number another active tenant has.
-- 2. A taken username reads "That username is taken. Choose another one." (TC-REG-03, TC-TPL-08, TC-PROF-12) and a
--    bad one "Username must be 4 to 30 letters, numbers, dots or underscores, in small letters only." (TC-REG-12, 13).

-- 1 -------------------------------------------------------------------------------------------------------------
create policy "owner adds tenants" on public.tenants for insert to authenticated with check (public.is_admin());

create function public.add_tenant(p_full_name text, p_contact_number text, p_room_id bigint,
                                  p_date_started date, p_email text default null)
returns bigint
language plpgsql security invoker set search_path = '' as $$
declare
  v_id bigint;
begin
  if not public.is_admin() then
    raise exception 'Only the owner can add tenants' using errcode = '42501';
  end if;
  insert into public.tenants (full_name, contact_number, email)
  values (trim(p_full_name), trim(p_contact_number), nullif(trim(coalesce(p_email, '')), ''))
  returning tenant_id into v_id;
  -- The room rules (active room, not full) stay in the room_assignments triggers.
  insert into public.room_assignments (tenant_id, room_id, date_started) values (v_id, p_room_id, p_date_started);
  return v_id;
end $$;
revoke execute on function public.add_tenant(text, text, bigint, date, text) from public, anon;
grant execute on function public.add_tenant(text, text, bigint, date, text) to authenticated;

-- 2 -------------------------------------------------------------------------------------------------------------
create or replace function public.change_username(p_user_id uuid, p_username text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_username !~ '^[a-z0-9._]{4,30}$' then
    raise exception 'Username must be 4 to 30 letters, numbers, dots or underscores, in small letters only' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.profiles where username = p_username and id <> p_user_id) then
    raise exception 'That username is taken. Choose another one.' using errcode = '23505';
  end if;
  update public.profiles set username = p_username where id = p_user_id;
  if not found then raise exception 'Account not found' using errcode = 'P0002'; end if;
end $$;
revoke execute on function public.change_username(uuid, text) from public, anon, authenticated;
grant execute on function public.change_username(uuid, text) to service_role;
