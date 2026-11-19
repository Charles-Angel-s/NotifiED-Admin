-- Apply after the original NotifiED schema and the organization contact/social migration.
-- The original review_status enum has only pending/approved/rejected. This extra
-- field keeps a final denial distinct from a request for changes in the UI.

alter table public.organization_submissions
  add column if not exists review_decision text,
  add column if not exists reviewed_by_name text;
alter table public.event_submissions
  add column if not exists review_decision text,
  add column if not exists reviewed_by_name text;
alter table public.organization_change_requests
  add column if not exists review_decision text,
  add column if not exists reviewed_by_name text;
alter table public.event_change_requests
  add column if not exists review_decision text,
  add column if not exists reviewed_by_name text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'organization_submissions_review_decision_check') then
    alter table public.organization_submissions
      add constraint organization_submissions_review_decision_check
      check (review_decision is null or review_decision in ('denied', 'needs_changes'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'event_submissions_review_decision_check') then
    alter table public.event_submissions
      add constraint event_submissions_review_decision_check
      check (review_decision is null or review_decision in ('denied', 'needs_changes'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'organization_change_requests_review_decision_check') then
    alter table public.organization_change_requests
      add constraint organization_change_requests_review_decision_check
      check (review_decision is null or review_decision in ('denied', 'needs_changes'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'event_change_requests_review_decision_check') then
    alter table public.event_change_requests
      add constraint event_change_requests_review_decision_check
      check (review_decision is null or review_decision in ('denied', 'needs_changes'));
  end if;
end $$;
