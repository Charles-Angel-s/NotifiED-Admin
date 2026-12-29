-- Apply only in an empty, dedicated mobile Supabase project.
begin;

create table public.student (
  id char(36) primary key,
  email varchar(320) not null unique,
  full_name varchar(255) not null,
  student_number varchar(50) not null unique,
  program_code varchar(100) not null,
  program_name varchar(150) not null,
  program_level varchar(30) not null check (program_level in ('shs','associate','bachelor','masters')),
  school_code varchar(100) not null,
  school varchar(100) not null,
  program varchar(150) not null,
  year_level varchar(30) check (year_level ~ '^([1-9]|1[0-2])$'),
  section varchar(100) not null,
  academic_info_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (id::text = (id::text::uuid)::text)
);

create table public.organization (
  id char(36) primary key default gen_random_uuid()::text,
  name varchar(150) not null,
  description text,
  goals text,
  category varchar(100),
  school_code varchar(100),
  school varchar(100),
  logo_url text,
  status varchar(20) not null default 'active' check (status in ('active','inactive')),
  approved_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  contacts varchar(50),
  officers varchar(50),
  social_links varchar(100),
  check (id::text = (id::text::uuid)::text)
);

create table public.event (
  id char(36) primary key default gen_random_uuid()::text,
  event_type varchar(30) not null check (event_type in ('organization','general')),
  host_name varchar(255),
  title varchar(200) not null,
  description text,
  category varchar(100),
  venue varchar(255),
  venue_location_note text,
  venue_capacity integer check (venue_capacity > 0),
  venue_details text,
  start_datetime timestamptz not null,
  end_datetime timestamptz not null,
  capacity integer check (capacity > 0),
  registration_required smallint not null default 1 check (registration_required in (0,1)),
  registration_deadline timestamptz,
  poster_url text,
  contact_name varchar(150),
  contact_email varchar(320),
  qr_token varchar(100) unique default replace(gen_random_uuid()::text, '-', ''),
  status varchar(20) not null default 'active' check (status in ('active','cancelled')),
  approved_at timestamptz not null default now(),
  eligible_programs char(50),
  eligible_year_levels char(50),
  check (id::text = (id::text::uuid)::text),
  check (end_datetime > start_datetime),
  check (registration_deadline <= start_datetime),
  check (event_type = 'organization' or host_name is not null)
);

create table public.event_organizer (
  event_id char(36) references public.event(id) on delete cascade,
  organization_id char(36) references public.organization(id),
  organization_role varchar(20) not null default 'host' check (organization_role in ('host','partner')),
  is_primary smallint not null default 0 check (is_primary in (0,1)),
  primary key (event_id, organization_id),
  check (is_primary = 0 or organization_role = 'host')
);

create table public.event_registration (
  id char(36) primary key default gen_random_uuid()::text,
  event_id char(36) not null references public.event(id),
  student_id char(36) not null references public.student(id) on delete cascade,
  status varchar(20) not null default 'registered' check (status in ('registered','cancelled')),
  registered_at timestamptz not null default now(),
  cancellation_reason text,
  cancelled_at timestamptz,
  attendee_name varchar(255),
  attendee_student_number varchar(50),
  attendee_email varchar(320),
  attendee_program varchar(150),
  attendee_year_level varchar(30),
  attendee_section varchar(100),
  unique (event_id, student_id),
  check (id::text = (id::text::uuid)::text)
);

create table public.student_saved_events (
  student_id char(36) references public.student(id) on delete cascade,
  event_id char(36) references public.event(id) on delete cascade,
  saved_at timestamptz not null default now(),
  primary key (student_id, event_id)
);

create table public.student_followed_organizations (
  student_id char(36) references public.student(id) on delete cascade,
  organization_id char(36) references public.organization(id) on delete cascade,
  followed_at timestamptz not null default now(),
  primary key (student_id, organization_id)
);

create index event_schedule_idx on public.event (status, start_datetime);
create index event_organizer_org_idx on public.event_organizer (organization_id);
create index event_registration_student_idx on public.event_registration (student_id);
create index student_saved_events_event_idx on public.student_saved_events (event_id);
create index student_followed_organizations_org_idx on public.student_followed_organizations (organization_id);

do $$
declare relation text;
begin
  foreach relation in array array['student','organization','event','event_organizer',
    'event_registration','student_saved_events','student_followed_organizations'] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated', relation);
    execute format('grant select on public.%I to authenticated', relation);
    execute format('grant all on public.%I to service_role', relation);
  end loop;
end $$;

create policy own_student on public.student for all to authenticated
  using (id = (select auth.uid())::text) with check (id = (select auth.uid())::text);
create policy active_organization on public.organization for select to authenticated using (status = 'active');
create policy own_registration on public.event_registration for select to authenticated
  using (student_id = (select auth.uid())::text);
create policy own_saved on public.student_saved_events for select to authenticated
  using (student_id = (select auth.uid())::text);
create policy remove_own_saved on public.student_saved_events for delete to authenticated
  using (student_id = (select auth.uid())::text);
create policy own_follows on public.student_followed_organizations for select to authenticated
  using (student_id = (select auth.uid())::text);
create policy remove_own_follows on public.student_followed_organizations for delete to authenticated
  using (student_id = (select auth.uid())::text);
create policy visible_event on public.event for select to authenticated using (
  status = 'active'
  or exists (select 1 from public.event_registration r where r.event_id = event.id)
  or exists (select 1 from public.student_saved_events s where s.event_id = event.id)
);
create policy visible_event_organizer on public.event_organizer for select to authenticated using (
  exists (select 1 from public.event e where e.id = event_organizer.event_id)
);

grant insert (id, email, full_name, student_number, program_code, year_level, section)
  on public.student to authenticated;
grant update (program_code, year_level, section) on public.student to authenticated;
grant insert (student_id, event_id), delete on public.student_saved_events to authenticated;
grant insert (student_id, organization_id), delete on public.student_followed_organizations to authenticated;

-- Supabase Auth is project-local. Deleting a login removes its mobile profile.
create function public.remove_mobile_profile() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.student where id = old.id::text;
  return old;
end $$;
revoke all on function public.remove_mobile_profile() from public, anon, authenticated;
create trigger remove_mobile_profile before delete on auth.users
for each row execute function public.remove_mobile_profile();

create schema mobile_private;
revoke all on schema mobile_private from public, anon, authenticated;
grant usage on schema mobile_private to authenticated, service_role;

create function mobile_private.event_can_be_saved(p_id char(36)) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.event e where e.id = p_id and e.status = 'active') $$;
revoke all on function mobile_private.event_can_be_saved(char) from public, anon, authenticated;
grant execute on function mobile_private.event_can_be_saved(char) to authenticated;

create policy insert_own_saved on public.student_saved_events for insert to authenticated
with check (student_id = (select auth.uid())::text and mobile_private.event_can_be_saved(event_id));
create policy insert_own_follow on public.student_followed_organizations for insert to authenticated
with check (student_id = (select auth.uid())::text
  and exists (select 1 from public.organization o where o.id = organization_id and o.status = 'active'));


-- Cache for read-only admin content that the ERD cannot represent losslessly.
-- Contains approved directory metadata, academic choices and public announcements only.
create table mobile_private.catalog_snapshot (
  singleton boolean primary key default true check (singleton),
  captured_at timestamptz not null,
  content jsonb not null
);

create function mobile_private.validate_student_profile() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  catalog jsonb;
  selected_program jsonb;
  selected_school jsonb;
begin
  if tg_op = 'INSERT' then
    perform 1 from auth.users u where u.id = new.id::text::uuid for key share;
    if not found then
      raise exception 'Student must have a mobile account' using errcode = '23503';
    end if;
    if coalesce((select auth.role()), '') = 'authenticated' and not exists (
      select 1 from auth.users u where u.id = new.id::text::uuid and lower(u.email) = lower(new.email)
        and lower(u.email) like '%@student.apc.edu.ph'
    ) then
      raise exception 'Student email must match the signed-in campus account' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' and (new.program_code, new.year_level, new.section)
      is not distinct from (old.program_code, old.year_level, old.section) then
    return new;
  end if;
  select content into catalog from mobile_private.catalog_snapshot;
  select p into selected_program from jsonb_array_elements(catalog->'programs') p
    where p->>'code' = new.program_code;
  select s into selected_school from jsonb_array_elements(catalog->'schools') s
    where s->>'id' = selected_program->>'school_id';
  if selected_school is null then
    raise exception 'Choose a valid academic program' using errcode = '23514';
  end if;
  new.program_name := selected_program->>'name';
  new.program := new.program_name;
  new.program_level := selected_program->>'level';
  new.school_code := selected_school->>'code';
  new.school := selected_school->>'name';
  if tg_op = 'UPDATE' then
    new.academic_info_updated_at := now();
  end if;
  if not (
    case new.program_level
      when 'shs' then coalesce(new.year_level in ('11','12'), false)
      when 'associate' then coalesce(new.year_level in ('1','2'), false)
      when 'bachelor' then coalesce(new.year_level in ('1','2','3','4'), false)
      when 'masters' then new.year_level is null
      else false
    end
  ) then
    raise exception 'Choose a valid year level for the program' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger validate_student_profile before insert or update on public.student
for each row execute function mobile_private.validate_student_profile();

create function mobile_private.event_restrictions(e public.event)
returns table (programs text[], years text[])
language sql stable set search_path = ''
as $$
  select case when e.eligible_programs = '@catalog' then
      coalesce(array(select jsonb_array_elements_text(s.content->'event_programs'->(e.id::text))), array[]::text[])
    else coalesce(string_to_array(nullif(e.eligible_programs::text, ''), ','), array[]::text[]) end,
    coalesce(string_to_array(nullif(e.eligible_year_levels::text, ''), ','), array[]::text[])
  from (select 1) seed left join mobile_private.catalog_snapshot s on s.singleton;
$$;

create function public.register_mobile_event(p_event_id text, p_attendee jsonb) returns public.event_registration
language plpgsql security definer set search_path = ''
as $$
declare
  person public.student;
  selected_event public.event;
  registration public.event_registration;
  allowed record;
begin
  select * into person from public.student where id = (select auth.uid())::text;
  if not found then raise exception 'Complete your student profile before registering'; end if;

  -- Serialize registrations for this event so the final seat cannot be booked twice.
  select * into selected_event from public.event where id = p_event_id for update;
  if not found then raise exception 'Event not available'; end if;
  select * into registration from public.event_registration
    where event_id = selected_event.id and student_id = person.id;
  if registration.status = 'registered' then return registration; end if;

  if selected_event.status <> 'active' or selected_event.registration_required <> 1
    or coalesce(selected_event.registration_deadline, selected_event.start_datetime) < clock_timestamp() then
    raise exception 'Registration is closed or unavailable';
  end if;
  select * into allowed from mobile_private.event_restrictions(selected_event);
  if (cardinality(allowed.programs) > 0 and not (person.program_code = any(allowed.programs)))
    or (selected_event.eligible_programs = '@catalog' and cardinality(allowed.programs) = 0)
    or (cardinality(allowed.years) > 0 and not coalesce(person.year_level = any(allowed.years), false)) then
    raise exception 'Your program or year level is not eligible';
  end if;
  if coalesce(least(selected_event.capacity, selected_event.venue_capacity), 2147483647) <=
    (select count(*) from public.event_registration r where r.event_id = selected_event.id and r.status = 'registered') then
    raise exception 'This event is full';
  end if;

  if nullif(trim(p_attendee->>'attendee_name'), '') is null
    or nullif(trim(p_attendee->>'attendee_student_number'), '') is null
    or not coalesce(trim(p_attendee->>'attendee_email') ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$', false)
    or nullif(trim(p_attendee->>'attendee_program'), '') is null
    or nullif(trim(p_attendee->>'attendee_section'), '') is null then
    raise exception 'Complete the required attendee details before registering';
  end if;

  insert into public.event_registration (event_id, student_id, attendee_name, attendee_student_number,
    attendee_email, attendee_program, attendee_year_level, attendee_section)
  values (selected_event.id, person.id, trim(p_attendee->>'attendee_name'),
    trim(p_attendee->>'attendee_student_number'), trim(p_attendee->>'attendee_email'),
    trim(p_attendee->>'attendee_program'), nullif(trim(p_attendee->>'attendee_year_level'), ''),
    trim(p_attendee->>'attendee_section'))
  on conflict (event_id, student_id) do update set status = 'registered', registered_at = now(),
    cancellation_reason = null, cancelled_at = null,
    attendee_name = excluded.attendee_name, attendee_student_number = excluded.attendee_student_number,
    attendee_email = excluded.attendee_email, attendee_program = excluded.attendee_program,
    attendee_year_level = excluded.attendee_year_level, attendee_section = excluded.attendee_section
  returning * into registration;
  return registration;
end $$;
revoke all on function public.register_mobile_event(text, jsonb) from public, anon, authenticated;
grant execute on function public.register_mobile_event(text, jsonb) to authenticated;

create function public.cancel_mobile_event(p_event_id text, p_reason text)
returns public.event_registration
language plpgsql security definer set search_path = ''
as $$
declare
  registration public.event_registration;
  reason text := nullif(btrim(p_reason), '');
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in before cancelling a registration';
  end if;
  if reason is null then
    raise exception 'A cancellation reason is required';
  end if;
  if length(reason) > 500 then
    raise exception 'The cancellation reason must be 500 characters or fewer';
  end if;

  select r.* into registration
  from public.event_registration r
  where r.event_id = p_event_id
    and r.student_id = (select auth.uid())::text
  for update;

  if not found then
    raise exception 'Your registration for this event was not found';
  end if;
  if registration.status <> 'registered' then
    raise exception 'This registration is already cancelled';
  end if;

  update public.event_registration r
  set status = 'cancelled',
      cancellation_reason = reason,
      cancelled_at = clock_timestamp()
  where r.id = registration.id
  returning r.* into registration;

  return registration;
end;
$$;
revoke all on function public.cancel_mobile_event(text, text) from public, anon, authenticated;
grant execute on function public.cancel_mobile_event(text, text) to authenticated;

commit;
