-- STAGING ONLY. Never run this fixture against production.
-- Creates two published portal events and two registrations on the primary event.
-- Re-running resets the fixed fixture submissions/events and leaves existing
-- registration rows unchanged.
--
-- Before running:
-- 1. Replace DEMO_ORGANIZER_AUTH_UUID with the UUID from Supabase Dashboard >
--    Authentication > Users. It must be an organizer recognized by
--    public.is_organizer().
-- 2. Replace DEMO_STUDENT_ONE_UUID and DEMO_STUDENT_TWO_UUID with two different
--    existing public.student.id values. (The portal repo has no base student
--    creation schema, and these IDs must satisfy public.event_registrations'
--    student foreign key.)
-- 3. Apply the core portal schema and its event category/venue migrations first.
--
-- Fixture event IDs:
--   22222222-2222-4222-8222-222222222201 = primary demo event
--   22222222-2222-4222-8222-222222222202 = overlapping venue event

begin;

do $$
declare
  demo_organizer_id uuid := 'DEMO_ORGANIZER_AUTH_UUID';
  demo_student_one_id uuid := 'DEMO_STUDENT_ONE_UUID';
  demo_student_two_id uuid := 'DEMO_STUDENT_TWO_UUID';
  demo_submission_id constant uuid := '11111111-1111-4111-8111-111111111201';
  conflict_submission_id constant uuid := '11111111-1111-4111-8111-111111111202';
  demo_event_id constant uuid := '22222222-2222-4222-8222-222222222201';
  conflict_event_id constant uuid := '22222222-2222-4222-8222-222222222202';
  demo_venue_id smallint;
  demo_category_id smallint;
  demo_start timestamptz := date_trunc('day', now()) + interval '30 days 10 hours';
  demo_end timestamptz := date_trunc('day', now()) + interval '30 days 12 hours';
begin
  if demo_organizer_id::text = 'DEMO_ORGANIZER_AUTH_UUID'
     or demo_student_one_id::text = 'DEMO_STUDENT_ONE_UUID'
     or demo_student_two_id::text = 'DEMO_STUDENT_TWO_UUID' then
    raise exception 'Replace all three UUID placeholders before running this staging fixture';
  end if;
  if demo_student_one_id = demo_student_two_id then
    raise exception 'Use two different student IDs for the registration fixtures';
  end if;
  if not exists (select 1 from auth.users where id = demo_organizer_id) then
    raise exception 'Organizer UUID is not present in auth.users';
  end if;
  if not exists (select 1 from public.student where id = demo_student_one_id)
     or not exists (select 1 from public.student where id = demo_student_two_id) then
    raise exception 'Both student UUIDs must exist in public.student';
  end if;

  select id into demo_category_id
  from public.event_categories
  order by id
  limit 1;
  if demo_category_id is null then
    raise exception 'Create at least one event category before running the fixture';
  end if;

  select id into demo_venue_id
  from public.venues
  where lower(name) = lower('NotifiED Change Request Demo Venue')
  order by id
  limit 1;
  if demo_venue_id is null then
    insert into public.venues(name)
    values ('NotifiED Change Request Demo Venue')
    returning id into demo_venue_id;
  end if;

  insert into public.event_submissions (
    id, submitted_by, status, event_type, host_name, title, description,
    category_id, venue_id, venue_details, start_datetime, end_datetime,
    capacity, registration_required, registration_deadline, open_to_outsiders,
    contact_name, contact_email
  ) values (
    demo_submission_id, demo_organizer_id, 'approved', 'general',
    'NotifiED Change Request Demo', 'Change Request Demo Event',
    'Staging fixture for event change request testing.',
    demo_category_id, demo_venue_id, null, demo_start, demo_end,
    100, true, demo_start - interval '1 day', false,
    'Demo Organizer', 'demo@example.invalid'
  )
  on conflict (id) do update set
    submitted_by = excluded.submitted_by,
    status = excluded.status,
    event_type = excluded.event_type,
    host_name = excluded.host_name,
    title = excluded.title,
    description = excluded.description,
    category_id = excluded.category_id,
    venue_id = excluded.venue_id,
    venue_details = excluded.venue_details,
    start_datetime = excluded.start_datetime,
    end_datetime = excluded.end_datetime,
    capacity = excluded.capacity,
    registration_required = excluded.registration_required,
    registration_deadline = excluded.registration_deadline,
    open_to_outsiders = excluded.open_to_outsiders,
    contact_name = excluded.contact_name,
    contact_email = excluded.contact_email;

  insert into public.event_submissions (
    id, submitted_by, status, event_type, host_name, title, description,
    category_id, venue_id, venue_details, start_datetime, end_datetime,
    capacity, registration_required, registration_deadline, open_to_outsiders,
    contact_name, contact_email
  ) values (
    conflict_submission_id, demo_organizer_id, 'approved', 'general',
    'NotifiED Change Request Demo', 'Change Request Venue Conflict',
    'Overlapping staging event used to exercise venue conflict validation.',
    demo_category_id, demo_venue_id, null, demo_start, demo_end,
    100, false, null, false, 'Demo Organizer', 'demo@example.invalid'
  )
  on conflict (id) do update set
    submitted_by = excluded.submitted_by,
    status = excluded.status,
    event_type = excluded.event_type,
    host_name = excluded.host_name,
    title = excluded.title,
    description = excluded.description,
    category_id = excluded.category_id,
    venue_id = excluded.venue_id,
    venue_details = excluded.venue_details,
    start_datetime = excluded.start_datetime,
    end_datetime = excluded.end_datetime,
    capacity = excluded.capacity,
    registration_required = excluded.registration_required,
    registration_deadline = excluded.registration_deadline,
    open_to_outsiders = excluded.open_to_outsiders,
    contact_name = excluded.contact_name,
    contact_email = excluded.contact_email;

  insert into public.events (
    id, submission_id, event_type, host_name, title, description, category_id,
    venue_id, venue_details, start_datetime, end_datetime, capacity,
    registration_required, registration_deadline, open_to_outsiders,
    contact_name, contact_email, status
  ) values
    (
      demo_event_id, demo_submission_id, 'general', 'NotifiED Change Request Demo',
      'Change Request Demo Event', 'Staging fixture for event change request testing.',
      demo_category_id, demo_venue_id, null, demo_start, demo_end, 100, true,
      demo_start - interval '1 day', false, 'Demo Organizer',
      'demo@example.invalid', 'active'
    ),
    (
      conflict_event_id, conflict_submission_id, 'general', 'NotifiED Change Request Demo',
      'Change Request Venue Conflict', 'Overlapping staging event used to exercise venue conflict validation.',
      demo_category_id, demo_venue_id, null, demo_start, demo_end, 100, false,
      null, false, 'Demo Organizer', 'demo@example.invalid', 'active'
    )
  on conflict (id) do update set
    submission_id = excluded.submission_id,
    event_type = excluded.event_type,
    host_name = excluded.host_name,
    title = excluded.title,
    description = excluded.description,
    category_id = excluded.category_id,
    venue_id = excluded.venue_id,
    venue_details = excluded.venue_details,
    start_datetime = excluded.start_datetime,
    end_datetime = excluded.end_datetime,
    capacity = excluded.capacity,
    registration_required = excluded.registration_required,
    registration_deadline = excluded.registration_deadline,
    open_to_outsiders = excluded.open_to_outsiders,
    contact_name = excluded.contact_name,
    contact_email = excluded.contact_email,
    status = excluded.status;

  insert into public.event_registrations (event_id, student_id, status)
  values (demo_event_id, demo_student_one_id, 'registered'),
         (demo_event_id, demo_student_two_id, 'registered')
  on conflict (event_id, student_id) do nothing;
end $$;

commit;

-- Result check:
-- select id, submission_id, title, venue_id, start_datetime, end_datetime, status
-- from public.events
-- where id in ('22222222-2222-4222-8222-222222222201',
--              '22222222-2222-4222-8222-222222222202')
-- order by id;
-- select event_id, count(*) as registration_count
-- from public.event_registrations
-- where event_id = '22222222-2222-4222-8222-222222222201'
-- group by event_id;
