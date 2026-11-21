-- Santos Boarding House Management System
-- M26 Forgot Password with an email code (QA, 2026-11-20). Runs after 20261121000000_email_codes.sql.
-- The account behind a username or an email, and where to send its code. Service role only (api/account/forgot):
-- it gives out the email, so visitors and signed-in users may not call it.
-- email is null when the account has no email on file; status tells an inactive account apart.
create function public.reset_target(p_identifier text)
returns table (user_id uuid, username text, email text, status public.record_status, tenant_id bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username,
         case when p.role = 'admin' then (select s.owner_email from public.billing_settings s limit 1) else t.email end,
         p.status, t.tenant_id
    from public.profiles p
    left join public.tenants t on t.user_id = p.id
   where p.username = public.login_username(p_identifier)
   limit 1;
$$;
revoke execute on function public.reset_target(text) from public, anon, authenticated;
grant execute on function public.reset_target(text) to service_role;
