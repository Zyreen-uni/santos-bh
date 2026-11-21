-- Santos Boarding House Management System
-- M27 Add Tenant from registered accounts, unique tenant details (QA 2026-11-20, scope set by the human 2026-11-21).
-- Runs after 20261121000100_reset_target.sql.
-- 1. The owner no longer types new tenant records: Add Tenant gives a room to a tenant who registered (M25).
--    add_tenant() is replaced by assign_registered_tenant(); the owner may not insert tenant records directly.
-- 2. No two active tenants share a full name (any letter case and spacing), an email (any letter case) or a contact
--    number (digits only). An inactive tenant's details may be used again.

-- 1 -------------------------------------------------------------------------------------------------------------
drop function public.add_tenant(text, text, bigint, date, text);

-- Gives a registered tenant (a login, active, no current room) a room from p_date. The room rules (capacity, active
-- room) stay in the room_assignments triggers, so a full room is refused there.
create function public.assign_registered_tenant(p_tenant_id bigint, p_room_id bigint, p_date_started date)
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  t public.tenants;
begin
  if not public.is_admin() then
    raise exception 'Only the owner can add tenants' using errcode = '42501';
  end if;
  select * into t from public.tenants where tenant_id = p_tenant_id;
  if not found or t.user_id is null then
    raise exception 'Only a tenant who registered an account can be added' using errcode = 'P0001';
  end if;
  if t.status <> 'active' then
    raise exception 'Only an active tenant can be given a room' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.room_assignments where tenant_id = p_tenant_id and date_ended is null) then
    raise exception 'This tenant already has a room' using errcode = 'P0001';
  end if;
  insert into public.room_assignments (tenant_id, room_id, date_started) values (p_tenant_id, p_room_id, p_date_started);
end $$;
revoke execute on function public.assign_registered_tenant(bigint, bigint, date) from public, anon;
grant execute on function public.assign_registered_tenant(bigint, bigint, date) to authenticated;

-- Tenant records are made only by the sign-up trigger (handle_new_user, security definer) after the email code.
drop policy "owner adds tenants" on public.tenants;

-- 2 -------------------------------------------------------------------------------------------------------------
drop index public.tenants_email_unique;
create unique index tenants_email_unique on public.tenants (lower(email)) where email is not null and status = 'active';
create unique index tenants_full_name_unique on public.tenants (lower(regexp_replace(trim(full_name), '\s+', ' ', 'g')))
  where status = 'active';
-- Only real numbers count: the app takes 7 or more digits (checkRegister, checkTenant), while a login made straight in
-- Auth gets an empty contact number and the reference test data uses '0917'. Those are not phone numbers to compare.
create unique index tenants_contact_unique on public.tenants (regexp_replace(contact_number, '\D', '', 'g'))
  where status = 'active' and length(regexp_replace(contact_number, '\D', '', 'g')) >= 7;

-- Register (M25) also refuses a full name or contact number another active tenant has, before a code is sent.
create or replace function public.register_taken(p_username text, p_email text, p_full_name text default null,
                                                 p_contact text default null) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.profiles where username = lower(trim(p_username))) then 'username'
    when exists (select 1 from public.tenants where status = 'active' and lower(email) = lower(trim(p_email)))
      or exists (select 1 from public.billing_settings where lower(owner_email) = lower(trim(p_email))) then 'email'
    when exists (select 1 from public.tenants where status = 'active'
                   and lower(regexp_replace(trim(full_name), '\s+', ' ', 'g')) = lower(regexp_replace(trim(p_full_name), '\s+', ' ', 'g'))) then 'full_name'
    when exists (select 1 from public.tenants where status = 'active'
                   and length(regexp_replace(p_contact, '\D', '', 'g')) >= 7
                   and regexp_replace(contact_number, '\D', '', 'g') = regexp_replace(p_contact, '\D', '', 'g')) then 'contact'
  end;
$$;
drop function public.register_taken(text, text);
revoke execute on function public.register_taken(text, text, text, text) from public, anon, authenticated;
grant execute on function public.register_taken(text, text, text, text) to service_role;

-- An inactive tenant's email may now be used again, so an email can sit on two records. Log in (and Forgot Password,
-- through reset_target) as the active one.
create or replace function public.login_username(p_identifier text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when position('@' in coalesce(p_identifier, '')) = 0 then lower(trim(p_identifier))
    else coalesce(
      (select p.username from public.tenants t join public.profiles p on p.id = t.user_id
        where lower(t.email) = lower(trim(p_identifier)) order by (t.status = 'active') desc, t.tenant_id desc limit 1),
      (select p.username from public.billing_settings s join public.profiles p on p.role = 'admin'
        where lower(s.owner_email) = lower(trim(p_identifier)) order by p.created_at limit 1))
  end;
$$;
