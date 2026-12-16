-- Install on the existing admin/source project. This RPC exports public campus content only.
begin;
create or replace function public.export_mobile_catalog() returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  announcements jsonb := '[]'::jsonb;
  officers jsonb := '[]'::jsonb;
  event_changes jsonb := '[]'::jsonb;
  result jsonb;
begin
  if to_regclass('public.mobile_public_announcements') is not null then
    execute 'select coalesce(jsonb_agg(a), ''[]''::jsonb) from
      (select announcement_id, title, content, created_at from public.mobile_public_announcements
       order by created_at desc limit 3) a' into announcements;
  end if;
  if to_regclass('public.organization_officer_directory') is not null then
    execute 'select coalesce(jsonb_agg(d), ''[]''::jsonb) from
      (select d.id, d.organization_id, d.display_name, d.position
       from public.organization_officer_directory d join public.organizations o
       on o.id = d.organization_id where o.status = ''active'') d' into officers;
  end if;

  -- Keep the export usable while the event management migration is being rolled out.
  if exists (
    select 1 from information_schema.columns where table_schema = 'public'
      and table_name = 'event_change_requests' and column_name = 'change_payload'
  ) then
    execute $changes$
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'event_id', r.event_id, 'changed_at', r.reviewed_at,
        'title', case
          when r.change_payload->>'status' = 'cancelled' then 'Event cancelled'
          when r.request_type = 'reschedule' or r.change_payload ?| array['start_datetime','end_datetime']
            then 'Event rescheduled'
          else 'Event details updated' end,
        'message', case when r.change_payload->>'status' = 'cancelled'
          then coalesce(r.base_event->>'title', e.title) || ': ' || coalesce(r.request_reason, 'The organizer cancelled the event.')
          else coalesce(r.change_payload->>'title', r.base_event->>'title', e.title)
            || '. Open the event to review the latest details.' end
      ) order by r.reviewed_at, r.id), '[]'::jsonb)
      from public.event_change_requests r join public.events e on e.id = r.event_id
      where r.status = 'approved' and r.change_payload is not null
        and r.reviewed_at >= now() - interval '90 days'
    $changes$ into event_changes;
  end if;

  with program_rules as (
    select ep.event_id, array_agg(p.code::text order by p.code) as codes
    from public.event_eligible_programs ep join public.programs p on p.id = ep.program_id
    group by ep.event_id
  ), year_rules as (
    select ey.event_id, string_agg(ey.year_level::text, ',' order by ey.year_level) as levels
    from public.event_eligible_year_levels ey group by ey.event_id
  ), mobile_events as (
    select e.id, e.event_type, e.host_name, e.title, e.description, ec.name as category,
      v.name as venue, v.location_note as venue_location_note, v.capacity as venue_capacity, e.venue_details,
      e.start_datetime, e.end_datetime, e.capacity, e.registration_required::integer as registration_required,
      e.registration_deadline, e.poster_url, e.contact_name, e.contact_email, e.qr_token, e.status, e.approved_at,
      case when length(array_to_string(pr.codes, ',')) > 50 or exists (
        select 1 from unnest(pr.codes) code where code like '%,%' or code = '@catalog'
      ) then '@catalog' else array_to_string(pr.codes, ',') end as eligible_programs,
      yr.levels as eligible_year_levels
    from public.events e
    left join public.event_categories ec on e.category_id = ec.id
    left join public.venues v on e.venue_id = v.id
    left join program_rules pr on e.id = pr.event_id
    left join year_rules yr on e.id = yr.event_id
    where e.status::text in ('active','cancelled')
  ), mobile_organizations as (
    select o.id, o.name, o.description, o.goals, oc.name as category, s.code as school_code,
      s.name as school, o.logo_url, o.status, o.approved_at, o.updated_at,
      (select c.email from public.organization_contacts c where c.organization_id = o.id
       and length(c.email) <= 50 order by c.sort_order, c.id limit 1) as contacts,
      (select d->>'display_name' from jsonb_array_elements(officers) d
       where d->>'organization_id' = o.id::text and length(d->>'display_name') <= 50
       order by d->>'id' limit 1) as officers,
      (select l.url from public.organization_social_links l where l.organization_id = o.id
       and length(l.url) <= 100 order by l.sort_order, l.id limit 1) as social_links
    from public.organizations o
    left join public.organization_categories oc on o.category_id = oc.id
    left join public.schools s on o.school_id = s.id
    where o.status::text in ('active','inactive')
  )
  select jsonb_build_object(
    'captured_at', statement_timestamp(),
    'events', coalesce((select jsonb_agg(e) from mobile_events e), '[]'::jsonb),
    'organizations', coalesce((select jsonb_agg(o) from mobile_organizations o), '[]'::jsonb),
    'organizers', coalesce((select jsonb_agg(jsonb_build_object('event_id', l.event_id,
      'organization_id', l.organization_id, 'organization_role', l.organization_role, 'is_primary', l.is_primary::integer))
      from public.event_organizers l join mobile_events e on e.id = l.event_id
      join mobile_organizations o on o.id = l.organization_id), '[]'::jsonb),
    'schools', coalesce((select jsonb_agg(jsonb_build_object('id', s.id,'code',s.code,'name',s.name))
      from public.schools s), '[]'::jsonb),
    'programs', coalesce((select jsonb_agg(jsonb_build_object('id', p.id,'school_id',p.school_id,
      'code',p.code,'name',p.name,'level',p.level)) from public.programs p), '[]'::jsonb),
    'contacts', coalesce((select jsonb_agg(jsonb_build_object('id', c.id,'organization_id',c.organization_id,
      'name',c.name,'email',c.email,'sort_order',c.sort_order)) from public.organization_contacts c
      join mobile_organizations o on o.id = c.organization_id and o.status = 'active'), '[]'::jsonb),
    'social_links', coalesce((select jsonb_agg(jsonb_build_object('id', l.id,'organization_id',l.organization_id,
      'platform',l.platform,'url',l.url,'sort_order',l.sort_order)) from public.organization_social_links l
      join mobile_organizations o on o.id = l.organization_id and o.status = 'active'), '[]'::jsonb),
    'officers', officers,
    'announcements', announcements,
    'event_changes', event_changes,
    'event_programs', coalesce((select jsonb_object_agg(pr.event_id, pr.codes)
      from program_rules pr join mobile_events e on e.id = pr.event_id and e.eligible_programs = '@catalog'), '{}'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function public.export_mobile_catalog() from public, anon, authenticated;
grant execute on function public.export_mobile_catalog() to service_role;
commit;
