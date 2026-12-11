-- Run against the old shared database from a privileged psql session.
-- The result contains student PII. Keep it outside source control.
select jsonb_build_object(
  'students', coalesce((select jsonb_agg(s) from (
    select s.id, s.email, s.full_name, s.student_number, p.code as program_code,
      s.year_level, s.section, s.academic_info_updated_at, s.created_at
    from public.student s left join public.programs p on p.id = s.program_id
  ) s), '[]'::jsonb),
  'registrations', coalesce((select jsonb_agg(r) from (
    select id, event_id, student_id, status, registered_at, attendee_name, attendee_student_number,
      attendee_email, attendee_program, attendee_year_level, attendee_section
    from public.event_registrations
  ) r), '[]'::jsonb),
  'bookmarks', coalesce((select jsonb_agg(s) from (
    select student_id, event_id, saved_at from public.student_saved_events
  ) s), '[]'::jsonb),
  'follows', coalesce((select jsonb_agg(f) from (
    select student_id, organization_id, followed_at from public.student_followed_organizations
  ) f), '[]'::jsonb)
);
