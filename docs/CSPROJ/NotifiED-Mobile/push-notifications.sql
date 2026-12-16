-- Remote push support for the NotifiED mobile app.
-- Apply in the dedicated mobile project after mobile-only-schema.sql.
-- Device tokens and delivery jobs are operational data in mobile_private.
-- Deploy docs/CSPROJ/supabase/functions/dispatch-push before enabling the cron job.

begin;

create table if not exists mobile_private.student_push_tokens (
  id bigint generated always as identity primary key,
  student_id char(36) not null references public.student(id) on delete cascade,
  installation_id text not null,
  expo_push_token text not null,
  platform text not null check (platform in ('android', 'ios')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, installation_id)
);

alter table mobile_private.student_push_tokens enable row level security;
drop policy if exists "Students manage their own push tokens" on mobile_private.student_push_tokens;
create policy "Students manage their own push tokens"
  on mobile_private.student_push_tokens for all to authenticated
  using (student_id = (select auth.uid())::text)
  with check (student_id = (select auth.uid())::text);
grant select, insert, update, delete on mobile_private.student_push_tokens to authenticated;
grant usage on schema mobile_private to authenticated, service_role;
grant usage, select on sequence mobile_private.student_push_tokens_id_seq to authenticated;
grant select, delete on mobile_private.student_push_tokens to service_role;
create or replace view public.student_push_tokens with (security_invoker = true) as
select * from mobile_private.student_push_tokens;
revoke all on public.student_push_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.student_push_tokens to authenticated;
grant select, delete on public.student_push_tokens to service_role;

create table if not exists mobile_private.push_notification_queue (
  id bigint generated always as identity primary key,
  student_id char(36) not null references public.student(id) on delete cascade,
  dedupe_key text not null unique,
  title text not null,
  body text not null,
  payload jsonb not null default '{}'::jsonb,
  scheduled_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now()
);

create index if not exists push_notification_queue_due_idx
  on mobile_private.push_notification_queue (scheduled_at, claimed_at)
  where sent_at is null;
alter table mobile_private.push_notification_queue enable row level security;
revoke all on mobile_private.push_notification_queue from anon, authenticated;

create or replace function public.enqueue_event_push_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_row public.event%rowtype;
  should_send boolean := false;
begin
  if tg_table_name = 'event' then
    event_row := new;
    if tg_op = 'INSERT' then
      should_send := true;
    else
      should_send := old.status is distinct from 'active';
    end if;
    -- General events have no event_organizers rows, so enqueue them here.
    if event_row.event_type = 'general'
       and event_row.status = 'active'
       and should_send then
      insert into mobile_private.push_notification_queue (student_id, dedupe_key, title, body, payload)
      select s.id,
             'event-published:' || event_row.id::text || ':' || s.id::text,
             'New campus event',
             event_row.title || ' is now on the campus calendar.',
             jsonb_build_object('eventId', event_row.id, 'kind', 'event')
      from public.student s
      where exists (select 1 from mobile_private.student_push_tokens t where t.student_id = s.id)
      on conflict (dedupe_key) do nothing;
    end if;
    return new;
  end if;

  -- Organization events are published by the admin approval function before
  -- it inserts event_organizers. Enqueue from the host link so the host exists.
  if new.organization_role <> 'host' then return new; end if;
  select * into event_row from public.event where id = new.event_id and status = 'active';
  if not found then return new; end if;

  insert into mobile_private.push_notification_queue (student_id, dedupe_key, title, body, payload)
  select s.id,
         'event-published:' || event_row.id::text || ':' || s.id::text,
         case when followed.student_id is not null
           then coalesce(org.name, 'An organization you follow') || ' posted an event'
           else 'New campus event'
         end,
         event_row.title || ' is now on the campus calendar.',
         jsonb_build_object('eventId', event_row.id, 'kind', case when followed.student_id is not null then 'followed-event' else 'event' end)
  from public.student s
  left join public.student_followed_organizations followed
    on followed.student_id = s.id and followed.organization_id = new.organization_id
  left join public.organization org on org.id = new.organization_id
  where exists (select 1 from mobile_private.student_push_tokens t where t.student_id = s.id)
  on conflict (dedupe_key) do nothing;
  return new;
end;
$$;

drop trigger if exists enqueue_general_event_push on public.event;
create trigger enqueue_general_event_push
  after insert or update of status on public.event
  for each row execute function public.enqueue_event_push_notifications();

drop trigger if exists enqueue_organization_event_push on public.event_organizer;
create trigger enqueue_organization_event_push
  after insert on public.event_organizer
  for each row execute function public.enqueue_event_push_notifications();

create or replace function public.enqueue_organization_push_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'active' then
      insert into mobile_private.push_notification_queue (student_id, dedupe_key, title, body, payload)
      select s.id,
             'organization-published:' || new.id::text || ':' || s.id::text,
             'New campus organization',
             new.name || ' is now in the organization directory.',
             jsonb_build_object('organizationId', new.id, 'kind', 'organization')
      from public.student s
      where exists (select 1 from mobile_private.student_push_tokens t where t.student_id = s.id)
      on conflict (dedupe_key) do nothing;
    end if;
    return new;
  end if;

  if old.status = 'active' and new.status = 'active'
     and (old.name, old.description, old.goals, old.category, old.school_code, old.logo_url, old.contacts, old.officers, old.social_links)
       is distinct from (new.name, new.description, new.goals, new.category, new.school_code, new.logo_url, new.contacts, new.officers, new.social_links) then
    insert into mobile_private.push_notification_queue (student_id, dedupe_key, title, body, payload)
    select f.student_id,
           'organization-updated:' || new.id::text || ':' || f.student_id::text || ':' || floor(extract(epoch from clock_timestamp()))::bigint::text,
           'An organization you follow posted an update',
           new.name || ' updated its organization profile.',
           jsonb_build_object('organizationId', new.id, 'kind', 'organization-update')
    from public.student_followed_organizations f
    join mobile_private.student_push_tokens t on t.student_id = f.student_id
    where f.organization_id = new.id
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists enqueue_organization_push on public.organization;
create trigger enqueue_organization_push
  after insert or update of name, description, goals, category, school_code, logo_url, status, contacts, officers, social_links
  on public.organization for each row
  execute function public.enqueue_organization_push_notifications();

create or replace function mobile_private.enqueue_registration_confirmation()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status <> 'registered' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'registered' then return new; end if;
  insert into mobile_private.push_notification_queue (student_id, dedupe_key, title, body, payload)
  select new.student_id,
         'registration-confirmed:' || new.id || ':' || extract(epoch from new.registered_at),
         'Registration confirmed',
         'You are registered for ' || e.title || '.',
         jsonb_build_object('eventId', e.id, 'kind', 'registration-confirmed')
  from public.event e
  where e.id = new.event_id
    and exists (select 1 from mobile_private.student_push_tokens t where t.student_id = new.student_id)
  on conflict (dedupe_key) do nothing;
  return new;
end;
$$;
revoke all on function mobile_private.enqueue_registration_confirmation() from public, anon, authenticated;
drop trigger if exists enqueue_registration_confirmation on public.event_registration;
create trigger enqueue_registration_confirmation
  after insert or update of status on public.event_registration
  for each row execute function mobile_private.enqueue_registration_confirmation();

create or replace function public.claim_push_notification_jobs(p_limit integer default 100)
returns table (id bigint, student_id char(36), title text, body text, payload jsonb, attempts integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role only';
  end if;

  -- Include the start time in the key so a rescheduled event can get a fresh reminder.
  insert into mobile_private.push_notification_queue (student_id, dedupe_key, title, body, payload)
  select r.student_id,
         'event-reminder:' || e.id::text || ':' || r.student_id::text || ':' || extract(epoch from e.start_datetime),
         'Your event starts soon',
         e.title || ' starts within 30 minutes.',
         jsonb_build_object('eventId', e.id, 'kind', 'event-reminder', 'targetEpoch', extract(epoch from e.start_datetime))
  from public.event_registration r
  join public.event e on e.id = r.event_id
  join mobile_private.student_push_tokens t on t.student_id = r.student_id
  where r.status = 'registered' and e.status = 'active'
    and e.start_datetime > now() and e.start_datetime <= now() + interval '30 minutes'
  group by r.student_id, e.id, e.title
  on conflict (dedupe_key) do nothing;

  -- Remind students who saved the event and still need to register.
  insert into mobile_private.push_notification_queue (student_id, dedupe_key, title, body, payload)
  select saved.student_id,
         'registration-deadline:' || e.id::text || ':' || saved.student_id::text || ':' || extract(epoch from e.registration_deadline),
         'Registration closes soon',
         'Registration for ' || e.title || ' closes within 3 days.',
         jsonb_build_object('eventId', e.id, 'kind', 'registration-deadline', 'targetEpoch', extract(epoch from e.registration_deadline))
  from public.student_saved_events saved
  join public.event e on e.id = saved.event_id
  join mobile_private.student_push_tokens t on t.student_id = saved.student_id
  where e.status = 'active' and e.registration_required = 1
    and e.registration_deadline > now()
    and e.registration_deadline <= now() + interval '72 hours'
    and not exists (select 1 from public.event_registration r
      where r.student_id = saved.student_id and r.event_id = e.id and r.status = 'registered')
  group by saved.student_id, e.id, e.title
  on conflict (dedupe_key) do nothing;

  -- A queued reminder can become stale before dispatch or a retry.
  update mobile_private.push_notification_queue q
  set sent_at = now(), last_error = 'Reminder expired or superseded'
  where q.sent_at is null
    and (q.claimed_at is null or q.claimed_at < now() - interval '5 minutes')
    and q.payload->>'kind' in ('event-reminder', 'registration-deadline')
    and not exists (
      select 1 from public.event e
      where e.id = (q.payload->>'eventId')::char(36) and e.status = 'active'
        and case q.payload->>'kind'
          when 'event-reminder' then e.start_datetime > now()
            and q.payload->'targetEpoch' = to_jsonb(extract(epoch from e.start_datetime))
            and exists (select 1 from public.event_registration r
              where r.event_id = e.id and r.student_id = q.student_id and r.status = 'registered')
          else e.registration_required = 1 and e.registration_deadline > now()
            and q.payload->'targetEpoch' = to_jsonb(extract(epoch from e.registration_deadline))
            and exists (select 1 from public.student_saved_events s
              where s.event_id = e.id and s.student_id = q.student_id)
            and not exists (select 1 from public.event_registration r
              where r.event_id = e.id and r.student_id = q.student_id and r.status = 'registered')
        end
    );

  return query
  with due as (
    select q.id from mobile_private.push_notification_queue q
    where q.sent_at is null and q.attempts < 8 and q.scheduled_at <= now()
      and (q.claimed_at is null or q.claimed_at < now() - interval '5 minutes')
    order by q.scheduled_at, q.id
    for update skip locked
    limit least(greatest(coalesce(p_limit, 100), 1), 500)
  ), claimed as (
    update mobile_private.push_notification_queue q
    set claimed_at = now(), attempts = q.attempts + 1
    from due where q.id = due.id
    returning q.id, q.student_id, q.title, q.body, q.payload, q.attempts
  )
  select claimed.id, claimed.student_id, claimed.title, claimed.body, claimed.payload, claimed.attempts
  from claimed;
end;
$$;

create or replace function public.finish_push_notification_job(
  p_id bigint, p_success boolean, p_error text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role only';
  end if;
  update mobile_private.push_notification_queue
  set sent_at = case when p_success or attempts >= 8 then now() else null end,
      claimed_at = null,
      last_error = case when p_success then null else left(coalesce(p_error, 'Push delivery failed'), 500) end
  where id = p_id and sent_at is null;
end;
$$;

revoke all on function public.claim_push_notification_jobs(integer) from public, anon, authenticated;
revoke all on function public.finish_push_notification_job(bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.claim_push_notification_jobs(integer) to service_role;
grant execute on function public.finish_push_notification_job(bigint, boolean, text) to service_role;

commit;

-- One-time secret setup (replace placeholders; never use the public anon key):
-- select vault.create_secret('https://YOUR_PROJECT_REF.supabase.co', 'notified_push_project_url');
-- select vault.create_secret('YOUR_RANDOM_DISPATCH_SECRET', 'notified_push_dispatch_secret');
-- Set the matching Edge Function secret with:
-- supabase secrets set PUSH_DISPATCH_SECRET=YOUR_RANDOM_DISPATCH_SECRET --project-ref YOUR_PROJECT_REF
-- After the Edge Function is deployed and the two Vault secrets exist, schedule it:
--
-- create extension if not exists pg_cron;
-- create extension if not exists pg_net with schema extensions;
-- select cron.unschedule(jobid) from cron.job where jobname = 'notified-dispatch-push';
-- select cron.schedule(
--   'notified-dispatch-push', '* * * * *',
--   $job$
--   select net.http_post(
--     url := (select decrypted_secret from vault.decrypted_secrets where name = 'notified_push_project_url') || '/functions/v1/dispatch-push',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'x-push-dispatch-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notified_push_dispatch_secret')
--     ),
--     body := '{}'::jsonb,
--     timeout_milliseconds := 10000
--   );
--   $job$
-- );
