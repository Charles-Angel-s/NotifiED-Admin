-- Run with psql from the private working directory containing mobile-student-data.json.
-- The destination must already contain the approved catalog and matching Auth user IDs.
\set ON_ERROR_STOP on
begin;
create temporary table student_transfer (payload jsonb not null) on commit drop;
\copy student_transfer from 'mobile-student-data.json' with (format csv, delimiter E'\x02', quote E'\x01', encoding 'UTF8')

do $$
declare
  data jsonb;
begin
  select payload into strict data from student_transfer;
  if exists (select 1 from public.student) then
    raise exception 'Student import requires an empty mobile student table';
  end if;

  if jsonb_typeof(data->'students') is distinct from 'array'
    or jsonb_typeof(data->'registrations') is distinct from 'array'
    or jsonb_typeof(data->'bookmarks') is distinct from 'array'
    or jsonb_typeof(data->'follows') is distinct from 'array' then
    raise exception 'Missing student transfer section';
  end if;

  insert into public.student
    (id, email, full_name, student_number, program_code, year_level, section, academic_info_updated_at, created_at)
  select id, email, full_name, student_number, program_code, year_level, section, academic_info_updated_at, created_at
  from jsonb_to_recordset(data->'students') as s(
    id text, email text, full_name text, student_number text, program_code text, year_level text,
    section text, academic_info_updated_at timestamptz, created_at timestamptz
  );

  insert into public.event_registration
    (id, event_id, student_id, status, registered_at, attendee_name, attendee_student_number,
     attendee_email, attendee_program, attendee_year_level, attendee_section)
  select id, event_id, student_id, status, registered_at, attendee_name, attendee_student_number,
    attendee_email, attendee_program, attendee_year_level, attendee_section
  from jsonb_to_recordset(data->'registrations') as r(
    id text, event_id text, student_id text, status text, registered_at timestamptz,
    attendee_name text, attendee_student_number text, attendee_email text, attendee_program text,
    attendee_year_level text, attendee_section text
  );

  insert into public.student_saved_events select student_id, event_id, saved_at
  from jsonb_to_recordset(data->'bookmarks') as s(student_id text, event_id text, saved_at timestamptz);

  insert into public.student_followed_organizations select student_id, organization_id, followed_at
  from jsonb_to_recordset(data->'follows') as f(student_id text, organization_id text, followed_at timestamptz);
end $$;
commit;
