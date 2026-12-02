-- M31 Clear Storage (FR-040). The owner deletes the GCash proof and bill photo files of one past month from the
-- Dashboard, to free up file storage. The payments, receipts and bills stay; only the picture files go.
--   cleared_files:   the files deleted this way, so the app can say "deleted to free up storage" instead of an error,
--                    and the monthly shrink job skips them.
--   clear_months():  the owner's list of past months that still have files, with counts and size.
--   files_to_clear(): the files of one month, for api/admin/storage (service role only).
-- A proof of a payment that is still Pending is never cleared (the owner has not checked it yet), and neither is
-- anything from the current month (Manila time).

create table public.cleared_files (
  bucket_id  text not null check (bucket_id in ('proofs', 'utility-bills')),
  path       text not null,
  month      date not null,
  bytes      bigint not null default 0,
  cleared_by uuid references public.profiles (id) on delete set null,
  cleared_at timestamptz not null default now(),
  primary key (bucket_id, path)
);
alter table public.cleared_files enable row level security;
-- The owner sees all; a tenant sees their own proofs and every bill photo (the same files they could open before).
create policy "owner or file reader sees cleared files" on public.cleared_files for select to authenticated
  using (public.is_admin()
         or bucket_id = 'utility-bills'
         or (bucket_id = 'proofs' and split_part(path, '/', 1) = (select auth.uid())::text));

-- Every proof and bill photo with its month, size, and whether it may be cleared now.
create function public.clearable_files()
returns table (bucket_id text, path text, month date, bytes bigint)
language sql stable security definer set search_path = '' as $$
  with files as (
    select 'proofs'::text as bucket_id, p.proof_path as path, b.billing_month as month
      from public.payments p join public.monthly_bills b on b.bill_id = p.bill_id
     where p.proof_path is not null and p.status <> 'pending'
    union
    select 'utility-bills', u.photo_path, u.billing_month from public.utility_bills u
  )
  select f.bucket_id, f.path, f.month, coalesce((o.metadata ->> 'size')::bigint, 0)
    from files f
    join storage.objects o on o.bucket_id = f.bucket_id and o.name = f.path
   where f.month < date_trunc('month', now() at time zone 'Asia/Manila')::date
     and not exists (select 1 from public.cleared_files c where c.bucket_id = f.bucket_id and c.path = f.path);
$$;
revoke execute on function public.clearable_files() from public, anon, authenticated;

create function public.clear_months()
returns table (month date, proofs integer, bill_photos integer, bytes bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Owner only' using errcode = '42501';
  end if;
  return query
    select f.month, (count(*) filter (where f.bucket_id = 'proofs'))::integer,
           (count(*) filter (where f.bucket_id = 'utility-bills'))::integer, sum(f.bytes)::bigint
      from public.clearable_files() f group by f.month order by f.month desc;
end $$;
revoke execute on function public.clear_months() from public, anon;
grant execute on function public.clear_months() to authenticated;

create function public.files_to_clear(p_month date)
returns table (bucket_id text, path text, month date, bytes bigint)
language sql stable security definer set search_path = '' as $$
  select * from public.clearable_files() f where f.month = date_trunc('month', p_month)::date order by f.bucket_id, f.path;
$$;
revoke execute on function public.files_to_clear(date) from public, anon, authenticated;

-- The monthly shrink job skips files that were cleared (they are gone).
create or replace function public.photos_due_for_shrink(p_months integer default 12, p_limit integer default 200)
returns table (bucket_id text, path text)
language sql stable security definer set search_path = '' as $$
  select d.bucket_id, d.path from (
    select 'proofs' as bucket_id, proof_path as path, created_at as made from public.payments where proof_path is not null
    union all
    select 'utility-bills', photo_path, billing_month::timestamptz from public.utility_bills
  ) d
  where d.made < now() - make_interval(months => p_months)
    and not exists (select 1 from public.archived_photos a where a.bucket_id = d.bucket_id and a.path = d.path)
    and not exists (select 1 from public.cleared_files c where c.bucket_id = d.bucket_id and c.path = d.path)
  order by d.made
  limit p_limit;
$$;
revoke execute on function public.photos_due_for_shrink(integer, integer) from public, anon, authenticated;
