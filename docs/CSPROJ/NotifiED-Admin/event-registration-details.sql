-- Apply once in Supabase SQL Editor before using the editable student
-- registration review form in the mobile app.
-- These values are a snapshot for this registration; they do not change the
-- student's saved profile or the profile used by event eligibility rules.

alter table public.event_registrations
  add column if not exists attendee_name text,
  add column if not exists attendee_student_number text,
  add column if not exists attendee_email text,
  add column if not exists attendee_program text,
  add column if not exists attendee_year_level text,
  add column if not exists attendee_section text;
