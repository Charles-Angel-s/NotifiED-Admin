-- Apply after the original NotifiED schema, admin-review-decisions.sql,
-- event-partner-organizations-migration.sql, and event-audience-venue-migration.sql.
-- Lets only the original organizer revise an event after Admin requests changes.
-- Parent and related event rows are updated atomically.

-- Remove the previous signature so clients cannot keep calling the version
-- that had no separate partner-organization list.
drop function if exists public.resubmit_event_submission(
  uuid, public.event_type, text, text, text, smallint, smallint, text,
  timestamptz, timestamptz, integer, boolean, timestamptz, text, text, text,
  uuid[], smallint[], smallint[]
);
drop function if exists public.resubmit_event_submission(
  uuid, public.event_type, text, text, text, smallint, smallint, text,
  timestamptz, timestamptz, integer, boolean, timestamptz, text, text, text,
  uuid[], uuid[], smallint[], smallint[]
);

create or replace function public.resubmit_event_submission(
  p_submission_id uuid,
  p_event_type public.event_type,
  p_host_name text,
  p_title text,
  p_description text,
  p_category_id smallint,
  p_venue_id smallint,
  p_venue_details text,
  p_start_datetime timestamptz,
  p_end_datetime timestamptz,
  p_capacity integer,
  p_registration_required boolean,
  p_registration_deadline timestamptz,
  p_poster_url text,
  p_contact_name text,
  p_contact_email text,
  p_host_organization_ids uuid[],
  p_partner_organization_ids uuid[],
  p_program_ids smallint[],
  p_year_levels smallint[],
  p_open_to_outsiders boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  submission public.event_submissions%rowtype;
  active_organization_count integer;
  selected_organization_count integer;
begin
  selected_organization_count :=
    coalesce(cardinality(p_host_organization_ids), 0)
    + coalesce(cardinality(p_partner_organization_ids), 0);

  if auth.uid() is null or not public.is_organizer() then
    raise exception 'Organizers only';
  end if;

  select * into submission
  from public.event_submissions
  where id = p_submission_id
  for update;

  if not found
     or submission.submitted_by <> auth.uid()
     or submission.status <> 'rejected'
     or submission.review_decision <> 'needs_changes' then
    raise exception 'This event submission is not eligible for resubmission';
  end if;

  if p_title is null or nullif(trim(p_title), '') is null
     or p_description is null or nullif(trim(p_description), '') is null
     or p_venue_id is null
     or p_start_datetime is null or p_end_datetime is null
     or p_end_datetime <= p_start_datetime
     or p_contact_name is null or nullif(trim(p_contact_name), '') is null
     or p_contact_email is null or nullif(trim(p_contact_email), '') is null then
    raise exception 'Title, description, venue, valid dates, contact name, and contact email are required';
  end if;

  if p_capacity is not null and p_capacity <= 0 then
    raise exception 'Capacity must be greater than zero';
  end if;
  if p_registration_deadline is not null and p_registration_deadline > p_start_datetime then
    raise exception 'Registration deadline must be no later than the event start';
  end if;
  if p_event_type = 'general' and nullif(trim(p_host_name), '') is null then
    raise exception 'Enter the host name for a general event';
  end if;
  if p_event_type = 'organization'
     and coalesce(cardinality(p_host_organization_ids), 0) = 0 then
    raise exception 'Choose at least one hosting organization';
  end if;
  if p_event_type = 'general' and coalesce(cardinality(p_host_organization_ids), 0) > 0 then
    raise exception 'General events use a host name instead of hosting organizations';
  end if;
  if exists (
    select 1
    from unnest(coalesce(p_host_organization_ids, '{}'::uuid[])) as host(id)
    where host.id = any(coalesce(p_partner_organization_ids, '{}'::uuid[]))
  ) then
    raise exception 'An organization cannot be both a host and a partner';
  end if;
  if selected_organization_count > 0 then
    select count(*) into active_organization_count
    from public.organizations
    where status = 'active'
      and id = any(
        coalesce(p_host_organization_ids, '{}'::uuid[])
        || coalesce(p_partner_organization_ids, '{}'::uuid[])
      );
    if active_organization_count <> selected_organization_count then
      raise exception 'One or more selected organizations are inactive, duplicated, or unavailable';
    end if;
  end if;
  if exists (
    select 1 from unnest(coalesce(p_year_levels, '{}'::smallint[])) as selected(year_level)
    where selected.year_level < 1 or selected.year_level > 12
  ) then
    raise exception 'Year levels must be between 1 and 12';
  end if;

  update public.event_submissions
  set event_type = p_event_type,
      host_name = case when p_event_type = 'general' then trim(p_host_name) else null end,
      title = trim(p_title),
      description = trim(p_description),
      category_id = p_category_id,
      venue_id = p_venue_id,
      venue_details = nullif(trim(p_venue_details), ''),
      start_datetime = p_start_datetime,
      end_datetime = p_end_datetime,
      capacity = p_capacity,
      registration_required = p_registration_required,
      registration_deadline = case when p_registration_required then p_registration_deadline else null end,
      open_to_outsiders = p_open_to_outsiders,
      poster_url = nullif(trim(p_poster_url), ''),
      contact_name = trim(p_contact_name),
      contact_email = trim(p_contact_email),
      status = 'pending',
      rejection_reason = null,
      review_decision = null,
      reviewed_by = null,
      reviewed_by_name = null,
      reviewed_at = null,
      submitted_at = now()
  where id = p_submission_id;

  delete from public.event_submission_organizations where submission_id = p_submission_id;
  insert into public.event_submission_organizations
    (submission_id, organization_id, is_primary, organization_role)
  select p_submission_id, selected.organization_id, selected.ordinality = 1, 'host'
  from unnest(coalesce(p_host_organization_ids, '{}'::uuid[])) with ordinality as selected(organization_id, ordinality);

  insert into public.event_submission_organizations
    (submission_id, organization_id, is_primary, organization_role)
  select p_submission_id, selected.organization_id, false, 'partner'
  from unnest(coalesce(p_partner_organization_ids, '{}'::uuid[])) as selected(organization_id);

  delete from public.event_submission_eligible_programs where submission_id = p_submission_id;
  insert into public.event_submission_eligible_programs (submission_id, program_id)
  select p_submission_id, program_id
  from unnest(coalesce(p_program_ids, '{}'::smallint[])) as selected(program_id);

  delete from public.event_submission_eligible_year_levels where submission_id = p_submission_id;
  insert into public.event_submission_eligible_year_levels (submission_id, year_level)
  select p_submission_id, year_level
  from unnest(coalesce(p_year_levels, '{}'::smallint[])) as selected(year_level);
end;
$$;

revoke all on function public.resubmit_event_submission(
  uuid, public.event_type, text, text, text, smallint, smallint, text,
  timestamptz, timestamptz, integer, boolean, timestamptz, text, text, text,
  uuid[], uuid[], smallint[], smallint[], boolean
) from public;
grant execute on function public.resubmit_event_submission(
  uuid, public.event_type, text, text, text, smallint, smallint, text,
  timestamptz, timestamptz, integer, boolean, timestamptz, text, text, text,
  uuid[], uuid[], smallint[], smallint[], boolean
) to authenticated;
