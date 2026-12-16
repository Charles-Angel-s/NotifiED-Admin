begin;

alter table public.event_change_requests
  add column if not exists change_payload jsonb,
  add column if not exists base_event jsonb;

-- Request submission and decisions must go through the RPCs.
revoke insert, update, delete on public.event_change_requests from public, anon, authenticated;
drop policy if exists event_change_insert on public.event_change_requests;
drop policy if exists event_change_admin_update on public.event_change_requests;
drop policy if exists event_change_select on public.event_change_requests;
create policy event_change_select on public.event_change_requests for select to authenticated
  using (submitted_by = (select auth.uid()) or (select public.is_admin()));

create or replace function public.event_change_candidate(
  p_event public.events, p_changes jsonb
) returns public.events
language plpgsql set search_path = ''
as $$
declare
  candidate public.events;
  venue_limit integer;
begin
  if jsonb_typeof(p_changes) is distinct from 'object' or p_changes = '{}'::jsonb
    or exists (
      select 1 from jsonb_object_keys(p_changes) as key
      where key not in ('title','description','category_id','venue_id','venue_details',
        'start_datetime','end_datetime','capacity','registration_required','registration_deadline',
        'poster_url','contact_name','contact_email','status')
    ) then
    raise exception 'Provide supported event changes.';
  end if;
  candidate := jsonb_populate_record(p_event, p_changes);
  if candidate.status = 'cancelled' then
    if p_changes <> '{"status":"cancelled"}'::jsonb then
      raise exception 'Submit cancellation separately from other changes.';
    end if;
    return candidate;
  end if;
  if candidate.status is distinct from 'active' or candidate.registration_required is null
     or nullif(btrim(candidate.title), '') is null or length(candidate.title) > 200
     or nullif(btrim(candidate.description), '') is null
     or nullif(btrim(candidate.contact_name), '') is null or length(candidate.contact_name) > 150
     or candidate.contact_email is null or length(candidate.contact_email) > 320
     or candidate.contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Enter a valid title, description, registration setting and contact details.';
  end if;
  if candidate.start_datetime is null or candidate.end_datetime is null
     or candidate.end_datetime <= candidate.start_datetime then
    raise exception 'End time must be after the start time.';
  end if;
  if (candidate.start_datetime, candidate.end_datetime)
      is distinct from (p_event.start_datetime, p_event.end_datetime)
      and candidate.start_datetime <= now() then
    raise exception 'A rescheduled event must start in the future.';
  end if;
  if candidate.registration_deadline > candidate.start_datetime then
    raise exception 'The registration deadline must be on or before the start time.';
  end if;
  if not candidate.registration_required and candidate.registration_deadline is not null then
    raise exception 'Clear the deadline when registration is disabled.';
  end if;
  select v.capacity into venue_limit from public.venues v where v.id = candidate.venue_id;
  if not found then raise exception 'Select an existing venue.'; end if;
  if candidate.capacity <= 0 or candidate.capacity > venue_limit then
    raise exception 'Capacity must be positive and within the venue capacity.';
  end if;
  if exists (
    select 1 from public.events e
    where e.id <> candidate.id and e.status = 'active' and e.venue_id = candidate.venue_id
      and tstzrange(e.start_datetime, e.end_datetime) && tstzrange(candidate.start_datetime, candidate.end_datetime)
  ) then raise exception 'The venue is already booked during this time.'; end if;
  return candidate;
end $$;

create or replace function public.apply_approved_event_candidate(p_event public.events)
returns void language sql set search_path = ''
as $$
  update public.events set title = p_event.title, description = p_event.description,
    category_id = p_event.category_id, venue_id = p_event.venue_id, venue_details = p_event.venue_details,
    start_datetime = p_event.start_datetime, end_datetime = p_event.end_datetime,
    capacity = p_event.capacity, registration_required = p_event.registration_required,
    registration_deadline = p_event.registration_deadline, poster_url = p_event.poster_url,
    contact_name = p_event.contact_name, contact_email = p_event.contact_email, status = p_event.status
  where id = p_event.id;
$$;

create or replace function public.submit_event_change_request(
  p_event_id uuid, p_proposed_changes jsonb, p_reason text, p_request_id uuid, p_request_type text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  published public.events;
  candidate public.events;
  request_id uuid := coalesce(p_request_id, gen_random_uuid());
  changes jsonb := p_proposed_changes;
  kind text := case when p_request_type = 'update' then 'edit' else p_request_type end;
  direct boolean;
begin
  if actor is null or not public.is_organizer() then raise exception 'Organizers only.'; end if;
  if kind is null or kind not in ('edit', 'reschedule', 'cancel') then
    raise exception 'Choose Edit, Reschedule, or Cancel.';
  end if;
  if nullif(btrim(p_reason), '') is null or length(p_reason) > 1000 then
    raise exception 'Enter a reason of up to 1,000 characters.';
  end if;
  if exists (select 1 from public.event_change_requests r
      where r.id = request_id and r.event_id = p_event_id and r.submitted_by = actor) then
    return request_id;
  end if;
  select e.* into published from public.events e
  join public.event_submissions s on s.id = e.submission_id
  where e.id = p_event_id and s.submitted_by = actor and s.status = 'approved'
  for update of e;
  if not found or published.status <> 'active' then
    raise exception 'Only the organizer who owns an active approved event can manage it.';
  end if;
  if exists (select 1 from public.event_change_requests r
      where r.id = request_id and r.event_id = p_event_id and r.submitted_by = actor) then
    return request_id;
  end if;
  if exists (select 1 from public.event_change_requests r
      where r.event_id = p_event_id and r.status = 'pending') then
    raise exception 'This event already has a request waiting for review.';
  end if;
  if kind = 'cancel' then
    if published.end_datetime <= now() then raise exception 'This event has already ended.'; end if;
    changes := '{"status":"cancelled"}'::jsonb;
  elsif changes ? 'status' then
    raise exception 'Use Cancel to change the event status.';
  end if;
  candidate := public.event_change_candidate(published, changes);
  if candidate is not distinct from published then raise exception 'Make a change before submitting.'; end if;
  if kind = 'reschedule' and (candidate.start_datetime, candidate.end_datetime)
      is not distinct from (published.start_datetime, published.end_datetime) then
    raise exception 'Choose a new start or end time.';
  end if;
  direct := kind = 'edit' and changes - array['contact_name','contact_email'] = '{}'::jsonb;
  if direct then perform public.apply_approved_event_candidate(candidate); end if;

  insert into public.event_change_requests (
    id, event_id, submitted_by, request_type, request_reason, change_payload, base_event,
    proposed_title, proposed_description, proposed_category_id, proposed_venue_id, proposed_venue_details,
    proposed_start_datetime, proposed_end_datetime, proposed_capacity, proposed_registration_required,
    proposed_registration_deadline, proposed_poster_url, proposed_contact_name, proposed_contact_email,
    proposed_status, status, reviewed_at
  ) values (
    request_id, published.id, actor, kind, btrim(p_reason), changes, to_jsonb(published),
    case when changes ? 'title' then candidate.title end,
    case when changes ? 'description' then candidate.description end,
    case when changes ? 'category_id' then candidate.category_id end,
    case when changes ? 'venue_id' then candidate.venue_id end,
    case when changes ? 'venue_details' then candidate.venue_details end,
    case when changes ? 'start_datetime' then candidate.start_datetime end,
    case when changes ? 'end_datetime' then candidate.end_datetime end,
    case when changes ? 'capacity' then candidate.capacity end,
    case when changes ? 'registration_required' then candidate.registration_required end,
    case when changes ? 'registration_deadline' then candidate.registration_deadline end,
    case when changes ? 'poster_url' then candidate.poster_url end,
    case when changes ? 'contact_name' then candidate.contact_name end,
    case when changes ? 'contact_email' then candidate.contact_email end,
    case when kind = 'cancel' then candidate.status end,
    case when direct then 'approved'::public.review_status else 'pending'::public.review_status end,
    case when direct then now() end
  );
  return request_id;
end $$;

-- A JSON null is an explicit clear. The legacy scalar columns are still populated.
alter table public.event_change_requests drop constraint if exists event_change_requests_check1;
alter table public.event_change_requests drop constraint if exists event_change_requests_has_changes;
alter table public.event_change_requests add constraint event_change_requests_has_changes check (
  (change_payload is not null and jsonb_typeof(change_payload) = 'object' and change_payload <> '{}'::jsonb)
  or num_nonnulls(proposed_title, proposed_description, proposed_category_id, proposed_venue_id,
    proposed_venue_details, proposed_start_datetime, proposed_end_datetime, proposed_capacity,
    proposed_registration_required, proposed_registration_deadline, proposed_poster_url,
    proposed_contact_name, proposed_contact_email, proposed_status) > 0
);

create or replace function public.review_event_change_request(
  p_decision text, p_request_id uuid, p_review_reason text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  request public.event_change_requests;
  published public.events;
  changes jsonb;
begin
  if actor is null or not public.is_admin() then raise exception 'Admins only.'; end if;
  if p_decision is null or p_decision not in ('approved','denied','needs_changes','rejected') then
    raise exception 'Choose Approve, Deny, or Needs changes.';
  end if;
  if p_decision <> 'approved' and (nullif(btrim(p_review_reason), '') is null or length(p_review_reason) > 1000) then
    raise exception 'Enter a review reason of up to 1,000 characters.';
  end if;
  select e.* into published from public.events e join public.event_change_requests r on r.event_id = e.id
    where r.id = p_request_id for update of e;
  if not found then raise exception 'Event change request not found.'; end if;
  select * into request from public.event_change_requests where id = p_request_id for update;
  if not found or request.status <> 'pending' then raise exception 'This request has already been reviewed.'; end if;

  if p_decision = 'approved' then
    if published.status <> 'active' or not exists (
      select 1 from public.event_submissions s where s.id = published.submission_id
        and s.submitted_by = request.submitted_by and s.status = 'approved'
    ) then raise exception 'This request does not belong to the owner of an active approved event.'; end if;
    if request.base_event is not null and request.base_event <> to_jsonb(published) then
      raise exception 'Event details changed after this request. Return it for revision.';
    end if;
    changes := coalesce(request.change_payload, jsonb_strip_nulls(jsonb_build_object(
      'title', request.proposed_title, 'description', request.proposed_description,
      'category_id', request.proposed_category_id, 'venue_id', request.proposed_venue_id,
      'venue_details', request.proposed_venue_details, 'start_datetime', request.proposed_start_datetime,
      'end_datetime', request.proposed_end_datetime, 'capacity', request.proposed_capacity,
      'registration_required', request.proposed_registration_required,
      'registration_deadline', request.proposed_registration_deadline, 'poster_url', request.proposed_poster_url,
      'contact_name', request.proposed_contact_name, 'contact_email', request.proposed_contact_email,
      'status', request.proposed_status
    )));
    if changes->>'status' = 'cancelled' and published.end_datetime <= now() then
      raise exception 'This event has already ended.';
    end if;
    perform public.apply_approved_event_candidate(public.event_change_candidate(published, changes));
  end if;

  update public.event_change_requests set
    status = case when p_decision = 'approved' then 'approved'::public.review_status else 'rejected'::public.review_status end,
    rejection_reason = case when p_decision <> 'approved' then btrim(p_review_reason) end,
    review_decision = case when p_decision = 'needs_changes' then 'needs_changes' when p_decision <> 'approved' then 'denied' end,
    reviewed_by = actor, reviewed_at = now(),
    change_payload = case when p_decision = 'approved' then changes else request.change_payload end
  where id = request.id;
end $$;

create or replace function public.approve_event_change_request(p_request_id uuid) returns void
language sql set search_path = ''
as $$ select public.review_event_change_request('approved', p_request_id, null) $$;

revoke all on function public.event_change_candidate(public.events, jsonb),
  public.apply_approved_event_candidate(public.events),
  public.submit_event_change_request(uuid, jsonb, text, uuid, text),
  public.review_event_change_request(text, uuid, text),
  public.approve_event_change_request(uuid) from public, anon, authenticated;
grant execute on function public.submit_event_change_request(uuid, jsonb, text, uuid, text),
  public.review_event_change_request(text, uuid, text),
  public.approve_event_change_request(uuid) to authenticated;

commit;
