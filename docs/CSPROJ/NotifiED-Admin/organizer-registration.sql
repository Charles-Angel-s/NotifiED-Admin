-- Apply in the portal Supabase project after the base NotifiED schema.
begin;

alter table public.organizer enable row level security;
alter table public.admin enable row level security;

-- Role records are managed by trusted database code. The browser may read its
-- own membership, even when another policy grants broader read access.
revoke all on public.organizer, public.admin from public, anon, authenticated;
grant select on public.organizer, public.admin to authenticated;

drop policy if exists organizer_read_own on public.organizer;
create policy organizer_read_own on public.organizer
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists organizer_limit_reads_to_self on public.organizer;
create policy organizer_limit_reads_to_self on public.organizer as restrictive
  for all to anon, authenticated
  using (user_id = (select auth.uid())) with check (false);

drop policy if exists admin_read_own on public.admin;
create policy admin_read_own on public.admin
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists admin_limit_reads_to_self on public.admin;
create policy admin_limit_reads_to_self on public.admin as restrictive
  for all to anon, authenticated
  using (user_id = (select auth.uid())) with check (false);

create or replace function public.activate_organizer_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  account auth.users%rowtype;
begin
  -- Use Auth's current record. The row lock serializes retries for this user.
  select * into account from auth.users where id = caller_id for update;

  if not found
     or account.email_confirmed_at is null
     or account.confirmation_sent_at is null
     or coalesce(account.encrypted_password, '') = ''
     or nullif(btrim(account.email), '') is null
     or account.raw_user_meta_data ->> 'registration_flow' is distinct from 'organizer'
     or coalesce(char_length(btrim(account.raw_user_meta_data ->> 'full_name')), 0) not between 1 and 120 then
    raise exception using errcode = '42501', message = 'Complete organizer signup and verify your email address first.';
  end if;

  if not exists (select 1 from public.organizer where user_id = caller_id) then
    insert into public.organizer (user_id) values (caller_id);
  end if;

  if public.is_organizer() is distinct from true then
    raise exception 'The portal role check did not recognize the organizer membership.';
  end if;
end;
$$;

revoke all on function public.activate_organizer_account() from public, anon, authenticated;
grant execute on function public.activate_organizer_account() to authenticated;

commit;
