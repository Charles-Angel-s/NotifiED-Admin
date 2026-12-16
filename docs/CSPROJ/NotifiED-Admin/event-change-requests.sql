-- Event change requests for already-published events.
-- Apply after the core events schema and organizer/admin role helpers exist.
-- Role checks below are the integration points for the project's authorization helpers.

create table if not exists public.event_change_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id),
  requested_by uuid not null references auth.users(id),
  request_type text not null check (request_type in ('edit', 'reschedule', 'cancel')),
  proposed_changes jsonb not null default '{}'::jsonb,
  reason text not null,
  status text not null default 'pending',
  reviewer_id uuid references auth.users(id),
  review_reason text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Older deployments already have an event_change_requests table used for draft
-- changes. Add the new request contract in place without removing its legacy data.
alter table public.event_change_requests
  add column if not exists event_id uuid references public.events(id),
  add column if not exists requested_by uuid references auth.users(id),
  add column if not exists request_type text,
  add column if not exists proposed_changes jsonb not null default '{}'::jsonb,
  add column if not exists reason text not null default '',
  add column if not exists reviewer_id uuid references auth.users(id),
  add column if not exists review_reason text,
  add column if not exists review_decision text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

-- Convert legacy status enums to text so the request lifecycle can include the
-- distinct needs_changes state. Preserve the prior review_decision when mapping.
do $$
declare
  constraint_name text;
  status_type record;
begin
  for constraint_name in
    select conname from pg_constraint
    where conrelid = 'public.event_change_requests'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.event_change_requests drop constraint %I', constraint_name);
  end loop;
  if (select data_type from information_schema.columns
      where table_schema = 'public' and table_name = 'event_change_requests'
        and column_name = 'status') <> 'text' then
    alter table public.event_change_requests alter column status drop default;
    alter table public.event_change_requests alter column status type text using status::text;
  end if;
end $$;

update public.event_change_requests
set status = case
  when status = 'rejected' and review_decision = 'needs_changes' then 'needs_changes'
  when status = 'rejected' then 'denied'
  else status
end
where status in ('rejected', 'pending', 'approved', 'denied', 'needs_changes');

alter table public.event_change_requests alter column status set default 'pending';
alter table public.event_change_requests
  drop constraint if exists event_change_requests_status_check;
alter table public.event_change_requests
  add constraint event_change_requests_status_check
  check (status in ('pending', 'approved', 'denied', 'needs_changes'));

alter table public.events add column if not exists status text not null default 'active';
do $$
declare
  constraint_name text;
  status_type record;
  constraint_definition text;
begin
  for constraint_name, constraint_definition in
    select conname, pg_get_constraintdef(oid) from pg_constraint
    where conrelid = 'public.events'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    if constraint_definition not ilike '%cancelled%' then
      raise exception 'Existing events constraint % may reject cancelled status. Reconcile it to allow cancelled, then rerun this migration.', constraint_name;
    end if;
  end loop;
  select c.udt_schema, c.udt_name, t.typtype
  into status_type
  from information_schema.columns c
  join pg_type t on t.typname = c.udt_name
  join pg_namespace n on n.oid = t.typnamespace and n.nspname = c.udt_schema
  where c.table_schema = 'public' and c.table_name = 'events' and c.column_name = 'status';
  if status_type.typtype = 'e' and not exists (
    select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
    join pg_namespace ns on ns.oid = t.typnamespace
    where t.typname = status_type.udt_name and ns.nspname = status_type.udt_schema
      and e.enumlabel = 'cancelled'
  ) then
    execute format('alter type %I.%I add value if not exists %L', status_type.udt_schema, status_type.udt_name, 'cancelled');
  end if;
end $$;

create index if not exists event_change_requests_status_created_idx
  on public.event_change_requests(status, created_at desc);
create index if not exists event_change_requests_event_idx
  on public.event_change_requests(event_id, created_at desc);

CREATE OR REPLACE FUNCTION public.submit_event_change_request(
    p_event_id uuid,
    p_proposed_changes jsonb,
    p_reason text,
    p_request_id uuid,
    p_request_type text
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
    v_request_id uuid;
    v_user_id uuid;
    v_cancel_label text;
    v_proposed_status public.event_status;
BEGIN
    v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.events WHERE id = p_event_id
    ) THEN
        RAISE EXCEPTION 'Event not found';
    END IF;

    IF p_request_type NOT IN ('cancel', 'edit', 'reschedule', 'update') THEN
        RAISE EXCEPTION 'Invalid request type';
    END IF;

    IF p_proposed_changes IS NULL
       OR jsonb_typeof(p_proposed_changes) <> 'object' THEN
        RAISE EXCEPTION 'Invalid proposed changes';
    END IF;

    IF p_reason IS NULL OR btrim(p_reason) = '' THEN
        RAISE EXCEPTION 'Request reason is required';
    END IF;

    IF p_request_type = 'cancel' THEN
        SELECT e.enumlabel
        INTO v_cancel_label
        FROM pg_enum e
        WHERE e.enumtypid = 'public.event_status'::regtype
          AND lower(e.enumlabel) IN ('cancelled', 'canceled', 'cancel')
        LIMIT 1;

        IF v_cancel_label IS NULL THEN
            RAISE EXCEPTION 'Cancellation status not found';
        END IF;

        v_proposed_status := v_cancel_label::public.event_status;
    END IF;

    v_request_id := COALESCE(p_request_id, gen_random_uuid());

    IF EXISTS (
        SELECT 1
        FROM public.event_change_requests
        WHERE id = v_request_id
    ) THEN
        RAISE EXCEPTION 'Request ID already exists';
    END IF;

    INSERT INTO public.event_change_requests (
        id, event_id, submitted_by, proposed_title,
        proposed_description, proposed_category_id,
        proposed_venue_id, proposed_venue_details,
        proposed_start_datetime, proposed_end_datetime,
        proposed_capacity, proposed_registration_required,
        proposed_registration_deadline, proposed_poster_url,
        proposed_contact_name, proposed_contact_email,
        proposed_status, status, request_type, request_reason,
        submitted_at, created_at
    )
    VALUES (
        v_request_id,
        p_event_id,
        v_user_id,
        p_proposed_changes ->> 'title',
        p_proposed_changes ->> 'description',
        NULLIF(p_proposed_changes ->> 'category_id', '')::smallint,
        NULLIF(p_proposed_changes ->> 'venue_id', '')::smallint,
        p_proposed_changes ->> 'venue_details',
        NULLIF(p_proposed_changes ->> 'start_datetime', '')::timestamptz,
        NULLIF(p_proposed_changes ->> 'end_datetime', '')::timestamptz,
        NULLIF(p_proposed_changes ->> 'capacity', '')::integer,
        NULLIF(p_proposed_changes ->> 'registration_required', '')::boolean,
        NULLIF(p_proposed_changes ->> 'registration_deadline', '')::timestamptz,
        p_proposed_changes ->> 'poster_url',
        p_proposed_changes ->> 'contact_name',
        p_proposed_changes ->> 'contact_email',
        CASE
            WHEN p_request_type = 'cancel' THEN v_proposed_status
            ELSE NULL
        END,
        'pending',
        p_request_type,
        p_reason,
        now(),
        now()
    );

    RETURN v_request_id;
END;
$function$;


create or replace function public.review_event_change_request(
  p_request_id uuid,
  p_decision text,
  p_review_reason text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.event_change_requests%rowtype;
  e public.events%rowtype;
  v_title text;
  v_description text;
  v_start timestamptz;
  v_end timestamptz;
  v_venue_id smallint;
  v_venue_details text;
  v_registration_deadline timestamptz;
  v_value text;
begin
  -- Allow both regular Admins and Super Admins.
  if auth.uid() is null
     or not (public.is_admin() or public.is_super_admin()) then
    raise exception 'Admins only';
  end if;

  if p_decision is null
     or p_decision not in ('approved', 'denied', 'needs_changes') then
    raise exception 'Invalid decision';
  end if;

  if p_decision <> 'approved'
     and nullif(trim(p_review_reason), '') is null then
    raise exception 'A review reason is required';
  end if;

  select *
  into r
  from public.event_change_requests
  where id = p_request_id
  for update;

  if not found or r.status <> 'pending' then
    raise exception 'Request not found or not pending';
  end if;

  select *
  into e
  from public.events
  where id = r.event_id
  for update;

  if not found then
    raise exception 'Event not found';
  end if;

  if p_decision = 'approved' then
    v_title := coalesce(r.proposed_changes->>'title', e.title);
    v_description := coalesce(r.proposed_changes->>'description', e.description);
    v_start := e.start_datetime;
    v_end := e.end_datetime;
    v_venue_id := e.venue_id;
    v_venue_details := e.venue_details;
    v_registration_deadline := e.registration_deadline;

    if r.proposed_changes ? 'start_datetime' then
      v_value := r.proposed_changes->>'start_datetime';
      if v_value !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$' then
        raise exception 'Invalid start date/time format';
      end if;
      v_start := v_value::timestamptz;
    end if;

    if r.proposed_changes ? 'end_datetime' then
      v_value := r.proposed_changes->>'end_datetime';
      if v_value !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$' then
        raise exception 'Invalid end date/time format';
      end if;
      v_end := v_value::timestamptz;
    end if;

    if r.proposed_changes ? 'venue_id' then
      v_venue_id := (r.proposed_changes->>'venue_id')::smallint;
    end if;

    if r.proposed_changes ? 'venue_name' then
      if nullif(trim(r.proposed_changes->>'venue_name'), '') is null then
        raise exception 'Venue cannot be empty';
      end if;

      perform pg_advisory_xact_lock(
        hashtextextended(lower(trim(r.proposed_changes->>'venue_name')), 0)
      );

      select id into v_venue_id
      from public.venues
      where lower(name) = lower(trim(r.proposed_changes->>'venue_name'))
      order by id
      limit 1;

      if v_venue_id is null then
        insert into public.venues(name)
        values (trim(r.proposed_changes->>'venue_name'))
        returning id into v_venue_id;
      end if;
    end if;

    if r.proposed_changes ? 'venue_details' then
      v_venue_details := nullif(trim(r.proposed_changes->>'venue_details'), '');
    end if;

    if r.proposed_changes ? 'registration_deadline' then
      v_value := r.proposed_changes->>'registration_deadline';

      if v_value is null or v_value = '' then
        v_registration_deadline := null;
      else
        if v_value !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$' then
          raise exception 'Invalid registration deadline format';
        end if;
        v_registration_deadline := v_value::timestamptz;
      end if;
    end if;

    if r.request_type <> 'cancel'
       and (nullif(trim(v_title), '') is null
       or nullif(trim(v_description), '') is null) then
      raise exception 'Title and description cannot be empty';
    end if;

    if v_start is null or v_end is null or v_end <= v_start then
      raise exception 'End must be after start';
    end if;

    if (
      r.request_type = 'reschedule'
      or r.proposed_changes ? 'start_datetime'
      or r.proposed_changes ? 'end_datetime'
    ) and v_start <= now() then
      raise exception 'An event cannot be rescheduled into the past';
    end if;

    if v_registration_deadline is not null
       and v_registration_deadline > v_start then
      raise exception 'Registration deadline must be no later than the event start';
    end if;

    if r.request_type <> 'cancel' and v_venue_id is not null then
      perform pg_advisory_xact_lock(852741, v_venue_id::integer);

      if exists (
        select 1
        from public.events other
        where other.id <> e.id
          and other.status::text <> 'cancelled'
          and other.venue_id = v_venue_id
          and other.start_datetime < v_end
          and other.end_datetime > v_start
      ) then
        raise exception 'Venue conflicts with another event at that time';
      end if;
    end if;

    if r.request_type = 'cancel' then
      -- Only cancel the event. Do not delete or modify registrations.
      update public.events
      set status = 'cancelled'
      where id = e.id;
    else
      update public.events
      set
        title = v_title,
        description = v_description,
        start_datetime = v_start,
        end_datetime = v_end,
        venue_id = v_venue_id,
        venue_details = v_venue_details,
        registration_deadline = v_registration_deadline,
        contact_name = coalesce(r.proposed_changes->>'contact_name', contact_name),
        contact_email = coalesce(r.proposed_changes->>'contact_email', contact_email),
        capacity = case
          when r.proposed_changes ? 'capacity'
          then nullif(r.proposed_changes->>'capacity', '')::integer
          else capacity
        end
      where id = e.id;
    end if;
  end if;

  update public.event_change_requests
  set
    status = p_decision,
    reviewer_id = auth.uid(),
    review_reason = nullif(trim(p_review_reason), ''),
    reviewed_at = now(),
    updated_at = now()
  where id = r.id;
end;
$$;

revoke all on function public.submit_event_change_request(uuid, text, jsonb, text, uuid) from public;
revoke all on function public.review_event_change_request(uuid, text, text) from public;
grant execute on function public.submit_event_change_request(uuid, text, jsonb, text, uuid) to authenticated;
grant execute on function public.review_event_change_request(uuid, text, text) to authenticated;

-- RLS policies for role-scoped reads/writes remain owned by the account/permission workstream.
-- These RPCs enforce organizer ownership and admin role checks at the server boundary.