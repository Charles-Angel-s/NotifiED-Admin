-- Apply in the portal Supabase project after organizer-registration.sql.
begin;

create schema if not exists portal_private;
revoke all on schema portal_private from public, anon, authenticated;

create table if not exists portal_private.super_admin (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table portal_private.super_admin enable row level security;
revoke all on table portal_private.super_admin from public, anon, authenticated;

-- Retain membership rows on revocation so existing references remain valid.
alter table public.admin add column if not exists access_enabled boolean not null default true;

create or replace function public.is_super_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from portal_private.super_admin membership
    join auth.users account on account.id = membership.user_id
    where membership.user_id = (select auth.uid()) and account.email_confirmed_at is not null
  );
$$;

-- Existing review functions and policies use this check. Read membership live
-- so revocation takes effect even for an Admin with a current session.
create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select not public.is_super_admin() and exists (
    select 1 from public.admin membership
    join auth.users account on account.id = membership.user_id
    where membership.user_id = (select auth.uid()) and membership.access_enabled
      and account.email_confirmed_at is not null
  );
$$;

create or replace function public.list_portal_admin_access(p_email text default null)
returns table (user_id uuid, email text, has_admin_access boolean, email_confirmed boolean)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception using errcode = '42501', message = 'Super Admin access is required.';
  end if;

  return query
    select account.id, account.email::text,
      exists (select 1 from public.admin membership where membership.user_id = account.id and membership.access_enabled) as has_access,
      account.email_confirmed_at is not null
    from auth.users account
    where account.email is not null
      and not exists (select 1 from portal_private.super_admin membership where membership.user_id = account.id)
      and (
        (p_email is null and exists (
          select 1 from public.admin membership where membership.user_id = account.id and membership.access_enabled
        ))
        or (p_email is not null and lower(account.email) = lower(btrim(p_email)))
      )
    order by lower(account.email), account.id;
end;
$$;

create or replace function public.set_portal_admin_access(p_user_id uuid, p_enabled boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  confirmed_at timestamptz;
begin
  if not public.is_super_admin() then
    raise exception using errcode = '42501', message = 'Super Admin access is required.';
  end if;

  if p_enabled is null then
    raise exception using errcode = '22023', message = 'Choose whether to grant or revoke Admin access.';
  end if;

  -- Serialize grants and revocations for the same account.
  select account.email_confirmed_at into confirmed_at
  from auth.users account
  where account.id = p_user_id and nullif(btrim(account.email), '') is not null
  for update;

  if not found then
    raise exception using errcode = '22023', message = 'The portal account was not found.';
  end if;
  if exists (select 1 from portal_private.super_admin membership where membership.user_id = p_user_id) then
    raise exception using errcode = '42501', message = 'Super Admin accounts are managed in Supabase.';
  end if;
  if p_enabled and confirmed_at is null then
    raise exception using errcode = '22023', message = 'The user must confirm their email before receiving Admin access.';
  end if;

  update public.admin set access_enabled = p_enabled where user_id = p_user_id;
  if not found and p_enabled then
    insert into public.admin (user_id, access_enabled) values (p_user_id, true);
  end if;
end;
$$;

revoke all on function public.is_super_admin() from public, anon, authenticated;
revoke all on function public.is_admin() from public, anon, authenticated;
revoke all on function public.list_portal_admin_access(text) from public, anon, authenticated;
revoke all on function public.set_portal_admin_access(uuid, boolean) from public, anon, authenticated;
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.list_portal_admin_access(text) to authenticated;
grant execute on function public.set_portal_admin_access(uuid, boolean) to authenticated;

commit;
