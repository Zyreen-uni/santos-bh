-- Santos Boarding House Management System
-- M24 Login with username or email (QA, 2026-11-20). Runs after 20261031000000_bill_snapshot.sql.
-- Logins stay "<username>@santosbh.local" in Auth. A real email lives on the tenant record (tenants.email) and, for
-- the owner, in Settings (billing_settings.owner_email). The Login page turns an email into its username with
-- login_username() and signs in as before. The same email is also where M25 and M26 send their codes.

-- One account per email, whatever the letter case. Register, Add Tenant and Edit Tenant refuse a used email.
create unique index tenants_email_unique on public.tenants (lower(email)) where email is not null;

-- The owner's own email, for the owner's Forgot Password (the owner has no tenant record).
alter table public.billing_settings
  add column owner_email text check (owner_email is null or owner_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');

-- "Username or Email" on the Login page. Text with "@" is an email: the username of the login whose tenant email or
-- owner email it is (any letter case), or null. Anything else is a username: returned lower case as it is. A visitor
-- can learn from this whether an email has an account; the username check on Register tells as much already.
create function public.login_username(p_identifier text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when position('@' in coalesce(p_identifier, '')) = 0 then lower(trim(p_identifier))
    else coalesce(
      (select p.username from public.tenants t join public.profiles p on p.id = t.user_id
        where lower(t.email) = lower(trim(p_identifier)) limit 1),
      (select p.username from public.billing_settings s join public.profiles p on p.role = 'admin'
        where lower(s.owner_email) = lower(trim(p_identifier)) order by p.created_at limit 1))
  end;
$$;
revoke execute on function public.login_username(text) from public;
grant execute on function public.login_username(text) to anon, authenticated, service_role;

-- QA: a taken username reads "Username has already been taken" everywhere (Register, Create Login, My Profile).
create or replace function public.change_username(p_user_id uuid, p_username text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_username !~ '^[a-z0-9._]{4,30}$' then
    raise exception 'Username must be 4 to 30 lowercase letters, numbers, dots or underscores' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.profiles where username = p_username and id <> p_user_id) then
    raise exception 'Username has already been taken' using errcode = '23505';
  end if;
  update public.profiles set username = p_username where id = p_user_id;
  if not found then raise exception 'Account not found' using errcode = 'P0002'; end if;
end $$;
revoke execute on function public.change_username(uuid, text) from public, anon, authenticated;
grant execute on function public.change_username(uuid, text) to service_role;
