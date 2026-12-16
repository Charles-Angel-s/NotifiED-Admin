-- Run in Mobile after the catalog and push migrations.
begin;

create table if not exists mobile_private.event_change_notices (
  id uuid primary key,
  event_id char(36) not null references public.event(id),
  changed_at timestamptz not null,
  title text not null,
  message text not null
);
alter table mobile_private.event_change_notices enable row level security;
revoke all on mobile_private.event_change_notices from public, anon, authenticated;
create index if not exists event_change_notices_event_date_idx
  on mobile_private.event_change_notices (event_id, changed_at desc);

create or replace function mobile_private.receive_event_change_notices()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not (new.content ? 'event_changes') then return new; end if;

  with received as (
    insert into mobile_private.event_change_notices (id, event_id, changed_at, title, message)
    select incoming.id, incoming.event_id, incoming.changed_at, incoming.title, incoming.message
    from jsonb_to_recordset(new.content->'event_changes')
      incoming(id uuid, event_id char(36), changed_at timestamptz, title text, message text)
    join public.event e on e.id = incoming.event_id
    on conflict (id) do nothing
    returning id, event_id, changed_at, title, message
  )
  insert into mobile_private.push_notification_queue (student_id, dedupe_key, title, body, payload)
  select r.student_id, 'event-change:' || n.id || ':' || r.student_id,
    n.title, left(n.message, 220),
    jsonb_build_object('eventId', n.event_id, 'kind', 'event-change')
  from received n
  join public.event_registration r on r.event_id = n.event_id
    and r.status = 'registered' and r.registered_at <= n.changed_at
  where exists (
    select 1 from mobile_private.student_push_tokens t where t.student_id = r.student_id
  )
  on conflict (dedupe_key) do nothing;

  -- Retire legacy reminders. The dispatcher validates newer jobs against the live schedule.
  update mobile_private.push_notification_queue q
  set sent_at = now(), last_error = 'Superseded by an event change'
  where q.sent_at is null and q.claimed_at is null
    and q.payload->>'kind' in ('event-reminder', 'registration-deadline')
    and not (q.payload ? 'targetEpoch')
    and exists (
      select 1 from jsonb_to_recordset(new.content->'event_changes')
        incoming(id uuid, event_id text, changed_at timestamptz, title text)
      where incoming.event_id = q.payload->>'eventId'
        and incoming.title in ('Event cancelled', 'Event rescheduled')
        and q.created_at <= incoming.changed_at
    );

  -- The private notice table holds cancellation reasons outside the shared catalog.
  new.content := new.content - 'event_changes';
  return new;
end $$;
revoke all on function mobile_private.receive_event_change_notices() from public, anon, authenticated;
drop trigger if exists receive_event_change_notices on mobile_private.catalog_snapshot;
create trigger receive_event_change_notices
before insert or update of content on mobile_private.catalog_snapshot
for each row execute function mobile_private.receive_event_change_notices();

create or replace function public.my_event_change_notices()
returns table (id uuid, event_id text, changed_at timestamptz, title text, message text)
language sql stable security definer set search_path = ''
as $$
  select n.id, n.event_id::text, n.changed_at, n.title, n.message
  from mobile_private.event_change_notices n
  join public.event_registration r on r.event_id = n.event_id
    and r.student_id = (select auth.uid())::text
    and r.status = 'registered' and r.registered_at <= n.changed_at
  where n.changed_at >= now() - interval '90 days'
  order by n.changed_at desc, n.id
  limit 100;
$$;
revoke all on function public.my_event_change_notices() from public, anon, authenticated;
grant execute on function public.my_event_change_notices() to authenticated;
commit;
