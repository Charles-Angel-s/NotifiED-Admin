# Event change request RPC manual tests

## Member implementation checklist

Status reflects the repository implementation. “Done in code” means the behavior is present in the code; it does not mean it has been verified in staging.

### Member 1 — Organizer event actions

| Item | Status | Notes |
| --- | --- | --- |
| [x] **M1.1** Edit, Reschedule, and Cancel appear only for published events | Done in code | Organizer actions are shown for events with `active` or `published` status. [EventChangeRequests.tsx](src/EventChangeRequests.tsx#L152) |
| [x] **M1.2** Organizer sees proposed changes, request status, and reviewer’s reason | Done in code | Request cards show status and proposed values; the organizer’s reason is shown, and the reviewer’s reason appears after review. [EventChangeRequests.tsx](src/EventChangeRequests.tsx#L131) |

### Member 2 — Admin review and database logic

| Item | Status | Notes |
| --- | --- | --- |
| [x] **M2.1** Exactly three decisions: Approve, Deny, Needs changes | Done in code | The SQL RPC accepts `approved`, `denied`, and `needs_changes`; the admin UI offers those decisions. [event-change-requests.sql](event-change-requests.sql#L165), [EventChangeRequests.tsx](src/EventChangeRequests.tsx#L136) |
| [x] **M2.2** Server validates dates, deadlines, and venue conflicts | Done in SQL; staging not verified | Validates date formats, end after start, past reschedules, deadline no later than event start, and overlapping events at the same venue. [event-change-requests.sql](event-change-requests.sql#L210) |
| [x] **M2.3** Approval keeps the same event ID | Done in SQL; staging not verified | Approval updates the existing event row using its ID. [event-change-requests.sql](event-change-requests.sql#L245) |
| [ ] **M2.4** Cancellation preserves existing registrations | Partial; staging not verified | The cancellation RPC updates only the event status and has no registration writes. The registration-count check is documented below, but still needs to be run against a database. [event-change-requests.sql](event-change-requests.sql#L235) |

### Remaining verification

- [ ] Run the documented staging flow below, especially same-ID approval and cancellation registration-count checks. These actions update database records, so use a disposable staging project.

Run this checklist against a disposable Supabase staging project after applying the core schema and `event-change-requests.sql`. These tests create request rows, update one event, and cancel another; do not point them at production data.

## Fixtures

Prepare these existing identities and records in staging:

- `OWNER_UUID`: an organizer who owns event A through `event_submissions.submitted_by`.
- `OTHER_ORGANIZER_UUID`: a different organizer who does not own event A.
- `ADMIN_UUID`: an account for which `public.is_admin()` returns true.
- `EVENT_A_UUID`: a future, active/published event owned by OWNER_UUID, with a registration deadline no later than its start.
- `EVENT_B_UUID`: another non-cancelled event at the same venue, with a future time window available for the conflict test.
- `EVENT_C_UUID`: a separate active/published event owned by OWNER_UUID, with at least one row in the portal table `public.event_registrations`.

Replace each uppercase placeholder below with its UUID. Before running the calls, verify the role helpers recognize the test identities. Run each code block separately in Supabase SQL Editor so a deliberately failing RPC does not abort the next check. The claim is set in the same block as the RPC with `set_config`. A returned error explicitly marked **expected** is a passing negative test.

## Short click-by-click demo

First apply `event-change-requests.sql` and run `demo-fixtures.sql` in staging after replacing its Auth/student UUID placeholders. Use the fixture event ID `22222222-2222-4222-8222-222222222201`.

1. Start the portal with `npm run dev` and open the printed local URL. Choose **Continue as Organizer** and sign in with the configured demo account.
2. Under **My event requests**, find **Change Request Demo Event**, click **Reschedule**, choose a future start/end time, set the venue to `NotifiED Change Request Demo Rescheduled Venue` (to avoid the conflict fixture), enter a reason, and submit.
3. In Supabase SQL Editor, get the request ID and verify it targets the fixture event:

```sql
select id as request_id, event_id, request_type, status, proposed_changes
from public.event_change_requests
where event_id = '22222222-2222-4222-8222-222222222201'
order by created_at desc;
```

4. Sign out, choose **Continue as Admin**, and sign in with an account for which `public.is_admin()` returns true. In **Event change review queue**, approve the pending reschedule.
5. Confirm approval updated the same event row; use the request ID from step 3:

```sql
select r.id as request_id, r.status as request_status, r.review_reason,
       e.id as event_id, e.title, e.start_datetime, e.end_datetime, e.venue_id
from public.event_change_requests r
join public.events e on e.id = r.event_id
where r.id = 'PASTE_REQUEST_UUID';
```

The two IDs must match. Sign out, return to **Continue as Organizer**, and send a **Cancel** request for that same event with a reason. Sign in as admin again and approve it.
6. Verify the event is cancelled and its two portal registrations remain:

```sql
select id, status from public.events
where id = '22222222-2222-4222-8222-222222222201';

select event_id, count(*) as registrations
from public.event_registrations
where event_id = '22222222-2222-4222-8222-222222222201'
group by event_id;
```

Expected final result: one event row with status `cancelled`, and a registration count of `2`. The organizer/admin test accounts must already be authorized by the project role helpers.

## 1. Past reschedule is rejected

As OWNER_UUID, create the request:

```sql
select set_config('request.jwt.claim.sub', 'OWNER_UUID', false);
select public.submit_event_change_request(
  'EVENT_A_UUID', 'reschedule',
  jsonb_build_object(
    'start_datetime', to_char((now() - interval '2 days') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') || '+00:00',
    'end_datetime', to_char((now() - interval '2 days' + interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') || '+00:00'
  ),
  'Test past-date validation'
);
```

Save the returned request UUID as `PAST_REQUEST_UUID`. As ADMIN_UUID, call:

```sql
select set_config('request.jwt.claim.sub', 'ADMIN_UUID', false);
select public.review_event_change_request('PAST_REQUEST_UUID', 'approved', null);
```

**Expected:** an error saying the event cannot be rescheduled into the past. Confirm the request is still `pending` and the event start time is unchanged.

## 2. Venue overlap is rejected

Create another reschedule request as OWNER_UUID for a time interval overlapping EVENT_B_UUID, using EVENT_B_UUID's venue:

```sql
select set_config('request.jwt.claim.sub', 'OWNER_UUID', false);
select public.submit_event_change_request(
  'EVENT_A_UUID', 'reschedule',
  jsonb_build_object(
    'start_datetime', 'FUTURE_OVERLAPPING_START_ISO',
    'end_datetime', 'FUTURE_OVERLAPPING_END_ISO',
    'venue_id', EVENT_B_VENUE_ID
  ),
  'Test venue conflict'
);
```

Replace the two ISO values with a future interval overlapping event B and `EVENT_B_VENUE_ID` with its numeric `venue_id`. Save the returned UUID as `CONFLICT_REQUEST_UUID`, then run:

```sql
select set_config('request.jwt.claim.sub', 'ADMIN_UUID', false);
select public.review_event_change_request('CONFLICT_REQUEST_UUID', 'approved', null);
```

**Expected:** `Venue conflicts with another event at that time`; the request stays pending and EVENT_A_UUID remains unchanged.

## 3. Deny and needs-changes require a reason

Create two separate pending requests as OWNER_UUID, saving their IDs as `DENY_REQUEST_UUID` and `CHANGES_REQUEST_UUID`. As ADMIN_UUID, run each call with a null reason:

```sql
select set_config('request.jwt.claim.sub', 'ADMIN_UUID', false);
select public.review_event_change_request('DENY_REQUEST_UUID', 'denied', null);
```

**Expected:** `A review reason is required`; the request remains pending. Run the needs-changes check separately:

```sql
select set_config('request.jwt.claim.sub', 'ADMIN_UUID', false);
select public.review_event_change_request('CHANGES_REQUEST_UUID', 'needs_changes', '  ');
```

**Expected:** `A review reason is required`; that request remains pending. Then decide both requests with reasons:

```sql
select set_config('request.jwt.claim.sub', 'ADMIN_UUID', false);
select public.review_event_change_request('DENY_REQUEST_UUID', 'denied', 'Test denial reason');
select public.review_event_change_request('CHANGES_REQUEST_UUID', 'needs_changes', 'Please revise the test details');
```

Confirm their statuses, `reviewer_id`, `review_reason`, and `reviewed_at` were saved.

## 4. A request can only be decided once

Use the already denied `DENY_REQUEST_UUID` and try:

```sql
select set_config('request.jwt.claim.sub', 'ADMIN_UUID', false);
select public.review_event_change_request('DENY_REQUEST_UUID', 'approved', null);
```

**Expected:** `Request not found or not pending`; the original denial and its review fields remain unchanged.

## 5. A non-owner organizer cannot submit for the event

Set the claim to OTHER_ORGANIZER_UUID and call:

```sql
select set_config('request.jwt.claim.sub', 'OTHER_ORGANIZER_UUID', false);
select public.submit_event_change_request(
  'EVENT_A_UUID', 'edit', jsonb_build_object('title', 'Unauthorized test edit'),
  'Test ownership check'
);
```

**Expected:** `Published event not found or not owned by this organizer`; no request is created.

## 6. A non-admin cannot call the review RPC

Create a fresh pending request as OWNER_UUID and save its ID as `ROLE_REQUEST_UUID`. Set the claim to OTHER_ORGANIZER_UUID and attempt:

```sql
select set_config('request.jwt.claim.sub', 'OTHER_ORGANIZER_UUID', false);
select public.review_event_change_request('ROLE_REQUEST_UUID', 'approved', null);
```

**Expected:** `Admins only`; the request remains pending and the event remains unchanged.

## 7. Approval retains the event ID

As OWNER_UUID, create a fresh edit request proposing a unique test title and save its returned UUID as `APPROVAL_REQUEST_UUID`:

```sql
select set_config('request.jwt.claim.sub', 'OWNER_UUID', false);
select public.submit_event_change_request(
  'EVENT_A_UUID', 'edit', jsonb_build_object('title', 'Approved test title'),
  'Test same-event-ID behavior'
);
```

As ADMIN_UUID, approve it:

```sql
select set_config('request.jwt.claim.sub', 'ADMIN_UUID', false);
select public.review_event_change_request('APPROVAL_REQUEST_UUID', 'approved', null);
select id, title from public.events where id = 'EVENT_A_UUID';
select event_id, status, reviewer_id, reviewed_at
from public.event_change_requests where id = 'APPROVAL_REQUEST_UUID';
```

**Expected:** the title changed, the event row still has ID EVENT_A_UUID, and the request is approved with reviewer metadata.

## 8. Cancellation preserves registrations

Use EVENT_C_UUID, which has at least one registration. Snapshot every registration row before approval so the test verifies identity and details, not only the count:

```sql
create temp table m24_registration_snapshot as
select id, event_id, student_id, status, registered_at, attendee_name,
       attendee_student_number, attendee_email, attendee_program,
       attendee_year_level, attendee_section
from public.event_registrations
where event_id = 'EVENT_C_UUID';

select count(*) as registrations_before_cancellation
from m24_registration_snapshot;
```

As OWNER_UUID, submit a `cancel` request with an empty JSON object and a non-empty reason. Save its returned UUID as `CANCEL_REQUEST_UUID`:

```sql
select set_config('request.jwt.claim.sub', 'OWNER_UUID', false);
select public.submit_event_change_request(
  'EVENT_C_UUID', 'cancel', '{}'::jsonb, 'Test cancellation preservation'
);
```

As ADMIN_UUID, approve it and check:

```sql
select set_config('request.jwt.claim.sub', 'ADMIN_UUID', false);
select public.review_event_change_request('CANCEL_REQUEST_UUID', 'approved', null);
select id, status from public.events where id = 'EVENT_C_UUID';

do $$
declare
  v_snapshot_count integer;
  v_current_count integer;
begin
  select count(*) into v_snapshot_count from m24_registration_snapshot;
  select count(*) into v_current_count
  from public.event_registrations
  where event_id = 'EVENT_C_UUID';

  if v_snapshot_count <> v_current_count then
    raise exception 'M2.4 failed: registration count changed from % to %',
      v_snapshot_count, v_current_count;
  end if;

  if exists (
    select id, event_id, student_id, status, registered_at, attendee_name,
           attendee_student_number, attendee_email, attendee_program,
           attendee_year_level, attendee_section
    from m24_registration_snapshot
    except
    select id, event_id, student_id, status, registered_at, attendee_name,
           attendee_student_number, attendee_email, attendee_program,
           attendee_year_level, attendee_section
    from public.event_registrations
    where event_id = 'EVENT_C_UUID'
  ) or exists (
    select id, event_id, student_id, status, registered_at, attendee_name,
           attendee_student_number, attendee_email, attendee_program,
           attendee_year_level, attendee_section
    from public.event_registrations
    where event_id = 'EVENT_C_UUID'
    except
    select id, event_id, student_id, status, registered_at, attendee_name,
           attendee_student_number, attendee_email, attendee_program,
           attendee_year_level, attendee_section
    from m24_registration_snapshot
  ) then
    raise exception 'M2.4 failed: registration rows changed or were replaced';
  end if;
end $$;

select count(*) as registrations_after_cancellation
from public.event_registrations
where event_id = 'EVENT_C_UUID';
```

**Expected:** the same event row exists with status `cancelled`; the registration count is unchanged; and all registration IDs and stored fields match the snapshot. The event change RPC has no registration-table writes.

