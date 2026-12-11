begin;
create function public.apply_mobile_catalog(p_snapshot jsonb) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  captured timestamptz := (p_snapshot->>'captured_at')::timestamptz;
  section_name text;
  relation_name text;
  oversize record;
begin
  if captured is null or captured > clock_timestamp() + interval '2 minutes' then
    raise exception 'Invalid catalog timestamp';
  end if;
  foreach section_name in array array['organizations','events','organizers','schools','programs',
    'announcements','contacts','social_links','officers']
  loop
    if jsonb_typeof(p_snapshot->section_name) is distinct from 'array' then
      raise exception 'Missing or invalid catalog section %', section_name;
    end if;
  end loop;
  if jsonb_typeof(p_snapshot->'event_programs') is distinct from 'object' then
    raise exception 'Invalid event program restrictions';
  end if;

  perform pg_advisory_xact_lock(239154);
  if exists (select 1 from mobile_private.catalog_snapshot where captured_at >= captured) then
    return false;
  end if;

  -- Explicit casts into char/varchar can truncate. Reject oversized source data before mapping.
  for section_name, relation_name in values
    ('organizations','organization'), ('events','event'), ('organizers','event_organizer')
  loop
    select row_data->>'id' as id, field.key into oversize
    from jsonb_array_elements(p_snapshot->section_name) row_data
    cross join lateral jsonb_each_text(row_data) field
    join information_schema.columns c on c.table_schema = 'public' and c.table_name = relation_name
      and c.column_name = field.key
    where length(field.value) > c.character_maximum_length
    limit 1;
    if found then
      raise exception 'Catalog value exceeds ERD length in %.% for %', relation_name, oversize.key, oversize.id;
    end if;
  end loop;
  if exists (
    select 1 from jsonb_array_elements(p_snapshot->'events') e
    where e->>'eligible_programs' = '@catalog' and
      case when jsonb_typeof(p_snapshot->'event_programs'->(e->>'id')) = 'array'
        then jsonb_array_length(p_snapshot->'event_programs'->(e->>'id')) = 0 else true end
  ) then
    raise exception 'Missing complete list of eligible programs';
  end if;

  insert into public.organization as current_row
  select * from jsonb_populate_recordset(null::public.organization, p_snapshot->'organizations')
  on conflict (id) do update set
    name = excluded.name,
    description = excluded.description,
    goals = excluded.goals,
    category = excluded.category,
    school_code = excluded.school_code,
    school = excluded.school,
    logo_url = excluded.logo_url,
    status = excluded.status,
    approved_at = excluded.approved_at,
    updated_at = excluded.updated_at,
    contacts = excluded.contacts,
    officers = excluded.officers,
    social_links = excluded.social_links
  where current_row is distinct from excluded;

  insert into public.event as current_row
  select * from jsonb_populate_recordset(null::public.event, p_snapshot->'events')
  on conflict (id) do update set
    event_type = excluded.event_type,
    host_name = excluded.host_name,
    title = excluded.title,
    description = excluded.description,
    category = excluded.category,
    venue = excluded.venue,
    venue_location_note = excluded.venue_location_note,
    venue_capacity = excluded.venue_capacity,
    venue_details = excluded.venue_details,
    start_datetime = excluded.start_datetime,
    end_datetime = excluded.end_datetime,
    capacity = excluded.capacity,
    registration_required = excluded.registration_required,
    registration_deadline = excluded.registration_deadline,
    poster_url = excluded.poster_url,
    contact_name = excluded.contact_name,
    contact_email = excluded.contact_email,
    qr_token = excluded.qr_token,
    status = excluded.status,
    approved_at = excluded.approved_at,
    eligible_programs = excluded.eligible_programs,
    eligible_year_levels = excluded.eligible_year_levels
  where current_row is distinct from excluded;

  delete from public.event_organizer link where not exists (
    select 1 from jsonb_populate_recordset(null::public.event_organizer, p_snapshot->'organizers') source
    where source.event_id = link.event_id and source.organization_id = link.organization_id
  );
  insert into public.event_organizer as current_row
  select * from jsonb_populate_recordset(null::public.event_organizer, p_snapshot->'organizers')
  on conflict (event_id, organization_id) do update set
    organization_role = excluded.organization_role, is_primary = excluded.is_primary
  where current_row is distinct from excluded;

  -- Retain history and the student-owned records that reference withdrawn content.
  update public.event e set status = 'cancelled' where e.status = 'active' and not exists (
    select 1 from jsonb_array_elements(p_snapshot->'events') source where source->>'id' = e.id::text
  );
  update public.organization o set status = 'inactive' where o.status = 'active' and not exists (
    select 1 from jsonb_array_elements(p_snapshot->'organizations') source where source->>'id' = o.id::text
  );

  insert into mobile_private.catalog_snapshot (captured_at, content)
  values (captured, p_snapshot - array['captured_at','events','organizations','organizers'])
  on conflict (singleton) do update
    set captured_at = excluded.captured_at, content = excluded.content;
  return true;
end $$;
revoke all on function public.apply_mobile_catalog(jsonb) from public, anon, authenticated;
grant execute on function public.apply_mobile_catalog(jsonb) to service_role;
commit;
