begin;

-- Read-only API shapes retained by the app for cached content and event cards.
grant select on mobile_private.catalog_snapshot to authenticated, service_role;

create view public.events with (security_invoker = true) as
select e.id, e.event_type, e.host_name, e.title, e.description,
  case when e.category is not null then jsonb_build_object('name', e.category) end as category,
  case when e.venue is not null then jsonb_build_object('name', e.venue) end as venue,
  e.venue_details, e.start_datetime, e.end_datetime, least(e.capacity, e.venue_capacity) as capacity,
  e.registration_required = 1 as registration_required, e.registration_deadline, e.poster_url,
  e.contact_name, e.contact_email, e.qr_token, e.status, e.approved_at,
  coalesce((
    select jsonb_agg(jsonb_build_object('organization_id', link.organization_id,
      'organization_role', link.organization_role, 'is_primary', link.is_primary = 1,
      'organization', case when o.id is not null then jsonb_build_object('name', o.name) end)
      order by link.is_primary desc, link.organization_id)
    from public.event_organizer link left join public.organization o on o.id = link.organization_id
    where link.event_id = e.id
  ), '[]'::jsonb) as organizers
from public.event e;

create view public.organizations with (security_invoker = true) as
select o.id, o.name, o.description, o.goals, o.logo_url, o.status, o.approved_at, o.updated_at,
  case when o.category is not null then jsonb_build_object('name', o.category) end as category,
  case when o.school_code is not null or o.school is not null
    then jsonb_build_object('code', o.school_code, 'name', o.school) end as school,
  s.id as school_id
from public.organization o
left join mobile_private.catalog_snapshot snap on snap.singleton
left join lateral jsonb_to_recordset(snap.content->'schools') s(id integer, code text)
  on s.code = o.school_code;

create view public.schools with (security_invoker = true) as
select s.* from mobile_private.catalog_snapshot snap
cross join lateral jsonb_to_recordset(snap.content->'schools') s(id integer, code text, name text);

create view public.programs with (security_invoker = true) as
select p.* from mobile_private.catalog_snapshot snap
cross join lateral jsonb_to_recordset(snap.content->'programs') p(id integer, school_id integer, code text, name text, level text);

create view public.announcement with (security_invoker = true) as
select a.* from mobile_private.catalog_snapshot snap
cross join lateral jsonb_to_recordset(snap.content->'announcements')
  a(announcement_id text, title text, content text, created_at timestamptz);

create view public.organization_contacts with (security_invoker = true) as
select c.* from mobile_private.catalog_snapshot snap
cross join lateral jsonb_to_recordset(snap.content->'contacts')
  c(id text, organization_id char(36), name text, email text, sort_order integer)
join public.organization o on o.id = c.organization_id;

create view public.organization_social_links with (security_invoker = true) as
select l.* from mobile_private.catalog_snapshot snap
cross join lateral jsonb_to_recordset(snap.content->'social_links')
  l(id text, organization_id char(36), platform text, url text, sort_order integer)
join public.organization o on o.id = l.organization_id;

create view public.organization_officer_directory with (security_invoker = true) as
select d.* from mobile_private.catalog_snapshot snap
cross join lateral jsonb_to_recordset(snap.content->'officers')
  d(id text, organization_id char(36), display_name text, position text)
join public.organization o on o.id = d.organization_id;

grant execute on function mobile_private.event_restrictions(public.event) to authenticated, service_role;
create view public.event_eligibility with (security_invoker = true) as
select e.id as event_id, r.programs, r.years
from public.event e cross join lateral mobile_private.event_restrictions(e) r;

create function mobile_private.active_event_registration_count(p_event_id char(36)) returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer from public.event_registration r
  where r.event_id = p_event_id and r.status = 'registered'
    and exists (select 1 from public.event e where e.id = p_event_id and (
      e.status = 'active' or exists (
        select 1 from public.event_registration own where own.event_id = e.id and own.student_id = (select auth.uid())::text
      ) or exists (
        select 1 from public.student_saved_events s where s.event_id = e.id and s.student_id = (select auth.uid())::text
      )
    ));
$$;
revoke all on function mobile_private.active_event_registration_count(char) from public, anon, authenticated;
grant execute on function mobile_private.active_event_registration_count(char) to authenticated, service_role;

create view public.event_registration_counts with (security_invoker = true) as
select e.id as event_id, mobile_private.active_event_registration_count(e.id) as registered_count
from public.event e;

revoke all on public.events, public.organizations, public.schools, public.programs, public.announcement,
  public.organization_contacts, public.organization_social_links, public.organization_officer_directory,
  public.event_eligibility, public.event_registration_counts from public, anon, authenticated;
grant select on public.events, public.organizations, public.schools, public.programs, public.announcement,
  public.organization_contacts, public.organization_social_links, public.organization_officer_directory,
  public.event_eligibility, public.event_registration_counts to authenticated, service_role;

commit;
