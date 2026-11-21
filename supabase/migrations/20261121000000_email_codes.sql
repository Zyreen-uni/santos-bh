-- Santos Boarding House Management System
-- M25 Register with an email code (QA, 2026-11-20; also used by M26 Forgot Password). Runs after 20261120000000_email_login.sql.
-- The codes live in a private schema that the API (PostgREST) does not serve. Only the service role (the api
-- functions) reaches them, through otp_issue and otp_check. Only a keyed hash of each code is kept (lib/otp.ts).
-- Not a public table on purpose: codes are short-lived secrets, so they stay out of the daily backup and out of reach
-- of every signed-in user.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.email_codes (
  code_id     bigint generated always as identity primary key,
  email       text not null,
  purpose     text not null check (purpose in ('register', 'reset')),
  user_id     uuid references auth.users (id) on delete cascade,  -- the account a reset code is for
  code_hash   text not null,
  attempts    int not null default 0,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '10 minutes',
  used_at     timestamptz
);
create index email_codes_lookup on private.email_codes (lower(email), purpose, created_at desc);
revoke all on private.email_codes from public, anon, authenticated;

-- A new code for an email and purpose. Returns 0 when it is saved, or the seconds left to wait when the last code is
-- under 60 seconds old (nothing saved). Older unused codes stop working: the newest code wins.
create function public.otp_issue(p_email text, p_purpose text, p_hash text, p_user_id uuid default null) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_last timestamptz;
begin
  select max(created_at) into v_last from private.email_codes
   where lower(email) = lower(trim(p_email)) and purpose = p_purpose;
  if v_last is not null and v_last > now() - interval '60 seconds' then
    return greatest(1, ceil(extract(epoch from (v_last + interval '60 seconds' - now())))::int);
  end if;
  update private.email_codes set used_at = now()
   where lower(email) = lower(trim(p_email)) and purpose = p_purpose and used_at is null;
  insert into private.email_codes (email, purpose, user_id, code_hash)
  values (lower(trim(p_email)), p_purpose, p_user_id, p_hash);
  -- Old rows are no use to anyone: keep the table small.
  delete from private.email_codes where created_at < now() - interval '1 day';
  return 0;
end $$;

-- Checks a code against the newest code for the email and purpose, and uses it up when it is right.
-- Answers: ok, wrong (one try counted), expired, locked (5 wrong tries), none (no code was sent).
-- p_user_id: for a reset, the account the code was sent for must be the one being reset.
create function public.otp_check(p_email text, p_purpose text, p_hash text, p_user_id uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c private.email_codes;
begin
  select * into c from private.email_codes
   where lower(email) = lower(trim(p_email)) and purpose = p_purpose
   order by created_at desc, code_id desc limit 1
   for update;
  if not found or c.used_at is not null then return 'none'; end if;
  if c.expires_at < now() then return 'expired'; end if;
  if c.attempts >= 5 then return 'locked'; end if;
  if c.code_hash <> p_hash or (p_user_id is not null and c.user_id is distinct from p_user_id) then
    update private.email_codes set attempts = attempts + 1 where code_id = c.code_id;
    return case when c.attempts + 1 >= 5 then 'locked' else 'wrong' end;
  end if;
  update private.email_codes set used_at = now() where code_id = c.code_id;
  return 'ok';
end $$;

revoke execute on function public.otp_issue(text, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.otp_check(text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.otp_issue(text, text, text, uuid) to service_role;
grant execute on function public.otp_check(text, text, text, uuid) to service_role;

-- Register (M25) asks before it sends a code: is the username or the email already used? Service role only.
create function public.register_taken(p_username text, p_email text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.profiles where username = lower(trim(p_username))) then 'username'
    when exists (select 1 from public.tenants where lower(email) = lower(trim(p_email)))
      or exists (select 1 from public.billing_settings where lower(owner_email) = lower(trim(p_email))) then 'email'
  end;
$$;
revoke execute on function public.register_taken(text, text) from public, anon, authenticated;
grant execute on function public.register_taken(text, text) to service_role;
