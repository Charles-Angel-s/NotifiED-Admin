-- Apply after the original NotifiED schema and event-partner-organizations-migration.sql.
-- Then apply the updated organizer-resubmit-event.sql so returned events can
-- save the new outsider-welcome flag.

-- Keep the event category picker aligned with the four requested categories.
insert into public.event_categories (name)
select requested.name
from (values
  ('Academic'),
  ('Performing Arts Group'),
  ('Socio-civic'),
  ('Special Interest Organizations')
) as requested(name)
where not exists (
  select 1 from public.event_categories existing where existing.name = requested.name
);

-- Preserve existing event category references by mapping the prior event choices
-- to their closest matching SAO category before removing the old lookup rows.
do $$
declare
  mapping record;
  source_id smallint;
  target_id smallint;
  unknown_categories text;
begin
  select string_agg(name, ', ' order by name)
    into unknown_categories
  from public.event_categories
  where name not in (
    'Academic', 'Performing Arts Group', 'Socio-civic', 'Special Interest Organizations',
    'Cultural', 'Seminar or Workshop', 'Seminar/Workshop', 'Social', 'Sports'
  );

  if unknown_categories is not null then
    raise exception 'Unmapped event categories found (%). Map these before applying this migration.', unknown_categories;
  end if;

  for mapping in
    select * from (values
      ('Cultural', 'Performing Arts Group'),
      ('Seminar or Workshop', 'Academic'),
      ('Seminar/Workshop', 'Academic'),
      ('Social', 'Socio-civic'),
      ('Sports', 'Special Interest Organizations')
    ) as category_map(old_name, new_name)
  loop
    select id into source_id from public.event_categories where name = mapping.old_name;
    select id into target_id from public.event_categories where name = mapping.new_name;
    if source_id is not null and target_id is not null then
      update public.event_submissions set category_id = target_id where category_id = source_id;
      update public.events set category_id = target_id where category_id = source_id;
      update public.event_change_requests set proposed_category_id = target_id where proposed_category_id = source_id;
    end if;
  end loop;

  delete from public.event_categories
  where name not in ('Academic', 'Performing Arts Group', 'Socio-civic', 'Special Interest Organizations');
end $$;

alter table public.event_submissions
  add column if not exists open_to_outsiders boolean not null default false;
alter table public.events
  add column if not exists open_to_outsiders boolean not null default false;

-- Let organizers and admins enter new venue names while reusing existing venues
-- case-insensitively. The event still stores a venue_id, so venue conflict rules work.
create or replace function public.get_or_create_event_venue(p_venue_name text)
returns smallint
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_name text := nullif(trim(p_venue_name), '');
  venue_id smallint;
begin
  if auth.uid() is null or not (public.is_organizer() or public.is_admin()) then
    raise exception 'Organizers or admins only';
  end if;
  if normalized_name is null then
    raise exception 'Enter a venue name';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(lower(normalized_name), 0));
  select id into venue_id
  from public.venues
  where lower(name) = lower(normalized_name)
  order by id
  limit 1;

  if venue_id is null then
    insert into public.venues (name) values (normalized_name)
    returning id into venue_id;
  end if;
  return venue_id;
end;
$$;

revoke all on function public.get_or_create_event_venue(text) from public;
grant execute on function public.get_or_create_event_venue(text) to authenticated;

-- Publish the outsider-welcome flag along with the host/partner roles.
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
     registration_required, registration_deadline, open_to_outsiders, poster_url,
     contact_name, contact_email)
  values
    (s.id, s.event_type, s.host_name, s.title, s.description, s.category_id,
     s.venue_id, s.venue_details, s.start_datetime, s.end_datetime, s.capacity,
     s.registration_required, s.registration_deadline, s.open_to_outsiders, s.poster_url,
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
