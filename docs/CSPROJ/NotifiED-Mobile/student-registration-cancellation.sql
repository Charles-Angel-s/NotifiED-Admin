-- Run in the Mobile Supabase SQL Editor.
-- Student cancellations retain the event_registration row and release its seat
-- through the existing registered_count query, which counts only active rows.
begin;

alter table public.event_registration
  add column if not exists cancellation_reason text,
  add column if not exists cancelled_at timestamptz;

create or replace function public.cancel_mobile_event(p_event_id text, p_reason text)
returns public.event_registration
language plpgsql security definer set search_path = ''
as $$
declare
  registration public.event_registration;
  reason text := nullif(btrim(p_reason), '');
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in before cancelling a registration';
  end if;
  if reason is null then
    raise exception 'A cancellation reason is required';
  end if;
  if length(reason) > 500 then
    raise exception 'The cancellation reason must be 500 characters or fewer';
  end if;

  select r.* into registration
  from public.event_registration r
  where r.event_id = p_event_id
    and r.student_id = (select auth.uid())::text
  for update;

  if not found then
    raise exception 'Your registration for this event was not found';
  end if;
  if registration.status <> 'registered' then
    raise exception 'This registration is already cancelled';
  end if;

  update public.event_registration r
  set status = 'cancelled',
      cancellation_reason = reason,
      cancelled_at = clock_timestamp()
  where r.id = registration.id
  returning r.* into registration;

  return registration;
end;
$$;

-- The existing registration RPC can reactivate a cancelled registration. Clear
-- the previous cancellation fields when that happens so they describe the
-- current registration status accurately.
create or replace function mobile_private.clear_cancellation_on_reregistration()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.status = 'cancelled' and new.status = 'registered' then
    new.cancellation_reason := null;
    new.cancelled_at := null;
  end if;
  return new;
end;
$$;
revoke all on function mobile_private.clear_cancellation_on_reregistration() from public, anon, authenticated;
drop trigger if exists clear_cancellation_on_reregistration on public.event_registration;
create trigger clear_cancellation_on_reregistration
before update of status on public.event_registration
for each row execute function mobile_private.clear_cancellation_on_reregistration();

revoke all on function public.cancel_mobile_event(text, text) from public, anon, authenticated;
grant execute on function public.cancel_mobile_event(text, text) to authenticated;

commit;
