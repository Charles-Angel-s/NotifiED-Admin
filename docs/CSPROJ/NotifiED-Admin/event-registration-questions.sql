-- Apply after event-audience-venue-migration.sql,
-- event-partner-organizations-migration.sql, and organizer-resubmit-event.sql.
-- Adds organizer-defined questions to event submissions and copies them to
-- approved events so the mobile registration flow can read them.

create table if not exists public.event_submission_registration_questions (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.event_submissions(id) on delete cascade,
  prompt text not null check (char_length(trim(prompt)) between 1 and 300),
  answer_type text not null check (answer_type in ('short_text', 'long_text', 'single_choice')),
  is_required boolean not null default false,
  options text[] not null default '{}',
  sort_order smallint not null default 0 check (sort_order between 0 and 9),
  created_at timestamptz not null default now(),
  check (
    (answer_type = 'single_choice' and cardinality(options) between 2 and 20)
    or (answer_type in ('short_text', 'long_text') and cardinality(options) = 0)
  )
);

create table if not exists public.event_registration_questions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  prompt text not null check (char_length(trim(prompt)) between 1 and 300),
  answer_type text not null check (answer_type in ('short_text', 'long_text', 'single_choice')),
  is_required boolean not null default false,
  options text[] not null default '{}',
  sort_order smallint not null default 0 check (sort_order between 0 and 9),
  created_at timestamptz not null default now(),
  check (
    (answer_type = 'single_choice' and cardinality(options) between 2 and 20)
    or (answer_type in ('short_text', 'long_text') and cardinality(options) = 0)
  )
);

create index if not exists event_submission_registration_questions_order_idx
  on public.event_submission_registration_questions (submission_id, sort_order);
create index if not exists event_registration_questions_order_idx
  on public.event_registration_questions (event_id, sort_order);

alter table public.event_submission_registration_questions enable row level security;
alter table public.event_registration_questions enable row level security;

drop policy if exists "Organizers and admins read event submission questions" on public.event_submission_registration_questions;
create policy "Organizers and admins read event submission questions"
on public.event_submission_registration_questions for select to authenticated
using (
  public.is_admin()
  or exists (
    select 1 from public.event_submissions s
    where s.id = submission_id and s.submitted_by = auth.uid() and public.is_organizer()
  )
);

drop policy if exists "Organizers add questions to their pending event submissions" on public.event_submission_registration_questions;
create policy "Organizers add questions to their pending event submissions"
on public.event_submission_registration_questions for insert to authenticated
with check (
  public.is_organizer()
  and exists (
    select 1 from public.event_submissions s
    where s.id = submission_id and s.submitted_by = auth.uid() and s.status = 'pending'
  )
);

drop policy if exists "Students read questions for active events" on public.event_registration_questions;
create policy "Students read questions for active events"
on public.event_registration_questions for select to authenticated
using (exists (select 1 from public.events e where e.id = event_id and e.status = 'active'));

grant select, insert on public.event_submission_registration_questions to authenticated;
grant select on public.event_registration_questions to authenticated;

-- Replace the previous resubmission RPC with a version that updates question
-- definitions in the same transaction as the rest of the event submission.
drop function if exists public.resubmit_event_submission(
  uuid, public.event_type, text, text, text, smallint, smallint, text,
  timestamptz, timestamptz, integer, boolean, timestamptz, text, text, text,
  uuid[], uuid[], smallint[], smallint[], boolean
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
  p_open_to_outsiders boolean,
  p_registration_questions jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  submission public.event_submissions%rowtype;
  selected_organization_count integer;
  active_organization_count integer;
begin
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

  if nullif(trim(p_title), '') is null or nullif(trim(p_description), '') is null
     or p_venue_id is null or p_start_datetime is null or p_end_datetime <= p_start_datetime
     or nullif(trim(p_contact_name), '') is null or nullif(trim(p_contact_email), '') is null then
    raise exception 'Title, description, venue, valid dates, contact name, and contact email are required';
  end if;
  if p_capacity is not null and p_capacity <= 0 then raise exception 'Capacity must be greater than zero'; end if;
  if p_registration_deadline is not null and p_registration_deadline > p_start_datetime then
    raise exception 'Registration deadline must be no later than the event start';
  end if;
  if p_event_type = 'general' and nullif(trim(p_host_name), '') is null then
    raise exception 'Enter the host name for a general event';
  end if;
  if p_event_type = 'organization' and coalesce(cardinality(p_host_organization_ids), 0) = 0 then
    raise exception 'Choose at least one hosting organization';
  end if;
  if p_event_type = 'general' and coalesce(cardinality(p_host_organization_ids), 0) > 0 then
    raise exception 'General events use a host name instead of hosting organizations';
  end if;

  selected_organization_count := coalesce(cardinality(p_host_organization_ids), 0) + coalesce(cardinality(p_partner_organization_ids), 0);
  if exists (
    select 1 from unnest(coalesce(p_host_organization_ids, '{}'::uuid[])) h(id)
    where h.id = any(coalesce(p_partner_organization_ids, '{}'::uuid[]))
  ) then raise exception 'An organization cannot be both a host and a partner'; end if;
  if selected_organization_count > 0 then
    select count(*) into active_organization_count from public.organizations
    where status = 'active' and id = any(coalesce(p_host_organization_ids, '{}'::uuid[]) || coalesce(p_partner_organization_ids, '{}'::uuid[]));
    if active_organization_count <> selected_organization_count then
      raise exception 'One or more selected organizations are inactive, duplicated, or unavailable';
    end if;
  end if;
  if exists (select 1 from unnest(coalesce(p_year_levels, '{}'::smallint[])) y(value) where y.value < 1 or y.value > 12) then
    raise exception 'Year levels must be between 1 and 12';
  end if;

  if p_registration_questions is null or jsonb_typeof(p_registration_questions) <> 'array'
     or jsonb_array_length(p_registration_questions) > 10 then
    raise exception 'Registration questions must be a list of at most 10 questions';
  end if;
  if not p_registration_required and jsonb_array_length(p_registration_questions) > 0 then
    raise exception 'Additional questions require event registration to be enabled';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_registration_questions) q(item)
    where nullif(trim(q.item->>'prompt'), '') is null
       or q.item->>'answer_type' not in ('short_text', 'long_text', 'single_choice')
       or q.item->>'is_required' not in ('true', 'false')
       or jsonb_typeof(q.item->'options') <> 'array'
       or (q.item->>'answer_type' = 'single_choice' and jsonb_array_length(q.item->'options') < 2)
       or (q.item->>'answer_type' in ('short_text', 'long_text') and jsonb_array_length(q.item->'options') <> 0)
  ) then
    raise exception 'Each additional question needs a prompt, supported answer type, valid options, and required setting';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_registration_questions) q(item)
    where q.item->>'answer_type' = 'single_choice'
      and exists (
        select 1 from jsonb_array_elements_text(q.item->'options') opt(value)
        where nullif(trim(opt.value), '') is null
      )
  ) then raise exception 'Single-choice answer options cannot be blank'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_registration_questions) q(item)
    cross join lateral jsonb_array_elements_text(q.item->'options') opt(value)
    where q.item->>'answer_type' = 'single_choice'
    group by q.item, lower(trim(opt.value))
    having count(*) > 1
  ) then raise exception 'Single-choice answer options must be unique'; end if;

  update public.event_submissions
  set event_type = p_event_type,
      host_name = case when p_event_type = 'general' then trim(p_host_name) else null end,
      title = trim(p_title), description = trim(p_description), category_id = p_category_id,
      venue_id = p_venue_id, venue_details = nullif(trim(p_venue_details), ''),
      start_datetime = p_start_datetime, end_datetime = p_end_datetime, capacity = p_capacity,
      registration_required = p_registration_required,
      registration_deadline = case when p_registration_required then p_registration_deadline else null end,
      open_to_outsiders = p_open_to_outsiders, poster_url = nullif(trim(p_poster_url), ''),
      contact_name = trim(p_contact_name), contact_email = trim(p_contact_email),
      status = 'pending', rejection_reason = null, review_decision = null,
      reviewed_by = null, reviewed_by_name = null, reviewed_at = null, submitted_at = now()
  where id = p_submission_id;

  delete from public.event_submission_organizations where submission_id = p_submission_id;
  insert into public.event_submission_organizations (submission_id, organization_id, is_primary, organization_role)
  select p_submission_id, h.organization_id, h.ordinality = 1, 'host'
  from unnest(coalesce(p_host_organization_ids, '{}'::uuid[])) with ordinality h(organization_id, ordinality);
  insert into public.event_submission_organizations (submission_id, organization_id, is_primary, organization_role)
  select p_submission_id, p.organization_id, false, 'partner'
  from unnest(coalesce(p_partner_organization_ids, '{}'::uuid[])) p(organization_id);

  delete from public.event_submission_eligible_programs where submission_id = p_submission_id;
  insert into public.event_submission_eligible_programs (submission_id, program_id)
  select p_submission_id, program_id from unnest(coalesce(p_program_ids, '{}'::smallint[])) x(program_id);
  delete from public.event_submission_eligible_year_levels where submission_id = p_submission_id;
  insert into public.event_submission_eligible_year_levels (submission_id, year_level)
  select p_submission_id, year_level from unnest(coalesce(p_year_levels, '{}'::smallint[])) x(year_level);

  delete from public.event_submission_registration_questions where submission_id = p_submission_id;
  insert into public.event_submission_registration_questions (submission_id, prompt, answer_type, is_required, options, sort_order)
  select p_submission_id,
         trim(q.item->>'prompt'),
         q.item->>'answer_type',
         (q.item->>'is_required')::boolean,
         array(select trim(opt.value) from jsonb_array_elements_text(q.item->'options') opt(value)),
         (q.ordinality - 1)::smallint
  from jsonb_array_elements(p_registration_questions) with ordinality q(item, ordinality);
end;
$$;

revoke all on function public.resubmit_event_submission(
  uuid, public.event_type, text, text, text, smallint, smallint, text,
  timestamptz, timestamptz, integer, boolean, timestamptz, text, text, text,
  uuid[], uuid[], smallint[], smallint[], boolean, jsonb
) from public;
grant execute on function public.resubmit_event_submission(
  uuid, public.event_type, text, text, text, smallint, smallint, text,
  timestamptz, timestamptz, integer, boolean, timestamptz, text, text, text,
  uuid[], uuid[], smallint[], smallint[], boolean, jsonb
) to authenticated;

-- Publish the approved questions together with the event.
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
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select * into s from public.event_submissions where id = p_submission_id for update;
  if not found or s.status <> 'pending' then raise exception 'Submission not found or not pending'; end if;

  insert into public.events
    (submission_id, event_type, host_name, title, description, category_id, venue_id, venue_details,
     start_datetime, end_datetime, capacity, registration_required, registration_deadline,
     open_to_outsiders, poster_url, contact_name, contact_email)
  values
    (s.id, s.event_type, s.host_name, s.title, s.description, s.category_id, s.venue_id, s.venue_details,
     s.start_datetime, s.end_datetime, s.capacity, s.registration_required, s.registration_deadline,
     s.open_to_outsiders, s.poster_url, s.contact_name, s.contact_email)
  returning id into new_event;

  insert into public.event_organizers (event_id, organization_id, is_primary, organization_role)
  select new_event, organization_id, is_primary, organization_role
  from public.event_submission_organizations where submission_id = s.id;
  insert into public.event_eligible_programs (event_id, program_id)
  select new_event, program_id from public.event_submission_eligible_programs where submission_id = s.id;
  insert into public.event_eligible_year_levels (event_id, year_level)
  select new_event, year_level from public.event_submission_eligible_year_levels where submission_id = s.id;
  insert into public.event_registration_questions (event_id, prompt, answer_type, is_required, options, sort_order)
  select new_event, prompt, answer_type, is_required, options, sort_order
  from public.event_submission_registration_questions where submission_id = s.id;

  update public.event_submissions set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now() where id = s.id;
  return new_event;
end;
$$;
