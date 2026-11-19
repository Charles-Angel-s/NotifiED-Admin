-- Apply after the original NotifiED schema and admin-review-decisions.sql.
-- Stores partner organizations separately from the event host/co-hosts.

alter table public.event_submission_organizations
  add column if not exists organization_role text not null default 'host';
alter table public.event_organizers
  add column if not exists organization_role text not null default 'host';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'event_submission_organizations_role_check'
      and conrelid = 'public.event_submission_organizations'::regclass
  ) then
    alter table public.event_submission_organizations
      add constraint event_submission_organizations_role_check
      check (organization_role in ('host', 'partner'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'event_organizers_role_check'
      and conrelid = 'public.event_organizers'::regclass
  ) then
    alter table public.event_organizers
      add constraint event_organizers_role_check
      check (organization_role in ('host', 'partner'));
  end if;
end $$;

-- Preserve the host/partner role when an Admin publishes a submitted event.
create or replace function public.approve_event_submission(p_submission_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.event_submissions%rowtype;
  new_event uuid;
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;

  select * into s
  from public.event_submissions
  where id = p_submission_id
  for update;

  if not found or s.status <> 'pending' then
    raise exception 'Submission not found or not pending';
  end if;

  insert into public.events
    (submission_id, event_type, host_name, title, description, category_id,
     venue_id, venue_details, start_datetime, end_datetime, capacity,
     registration_required, registration_deadline, poster_url,
     contact_name, contact_email)
  values
    (s.id, s.event_type, s.host_name, s.title, s.description, s.category_id,
     s.venue_id, s.venue_details, s.start_datetime, s.end_datetime, s.capacity,
     s.registration_required, s.registration_deadline, s.poster_url,
     s.contact_name, s.contact_email)
  returning id into new_event;

  insert into public.event_organizers
    (event_id, organization_id, is_primary, organization_role)
  select new_event, organization_id, is_primary, organization_role
  from public.event_submission_organizations
  where submission_id = s.id;

  insert into public.event_eligible_programs (event_id, program_id)
  select new_event, program_id
  from public.event_submission_eligible_programs
  where submission_id = s.id;

  insert into public.event_eligible_year_levels (event_id, year_level)
  select new_event, year_level
  from public.event_submission_eligible_year_levels
  where submission_id = s.id;

  update public.event_submissions
  set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
  where id = s.id;

  return new_event;
end;
$$;
