-- Apply after organization-contacts-social-migration.sql and admin-review-decisions.sql.
-- Keep organization review decisions inside security-definer RPCs so the admin
-- UI does not depend on direct UPDATE access to submission tables.

create or replace function public.review_organization_submission(
  p_submission_id uuid,
  p_decision text,
  p_review_reason text default null,
  p_reviewer_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_organization_id uuid;
  v_review_decision text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Admins only';
  end if;
  if p_decision is null or p_decision not in ('approved', 'denied', 'needs_changes') then
    raise exception 'Invalid organization review decision';
  end if;

  if p_decision = 'approved' then
    v_organization_id := public.approve_organization_submission(p_submission_id);
    update public.organization_submissions
    set reviewed_by_name = nullif(trim(p_reviewer_name), ''),
        review_decision = null
    where id = p_submission_id;
    return v_organization_id;
  end if;

  if nullif(trim(p_review_reason), '') is null then
    raise exception 'A review reason is required';
  end if;
  v_review_decision := case when p_decision = 'needs_changes' then 'needs_changes' else 'denied' end;

  update public.organization_submissions
  set status = 'rejected',
      rejection_reason = trim(p_review_reason),
      review_decision = v_review_decision,
      reviewed_by_name = nullif(trim(p_reviewer_name), ''),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = p_submission_id and status = 'pending';
  if not found then
    raise exception 'Submission not found or not pending';
  end if;
  return null;
end;
$$;

create or replace function public.review_organization_change_request(
  p_request_id uuid,
  p_decision text,
  p_review_reason text default null,
  p_reviewer_name text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_review_decision text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Admins only';
  end if;
  if p_decision is null or p_decision not in ('approved', 'denied', 'needs_changes') then
    raise exception 'Invalid organization review decision';
  end if;

  if p_decision = 'approved' then
    perform public.approve_organization_change_request(p_request_id);
    update public.organization_change_requests
    set reviewed_by_name = nullif(trim(p_reviewer_name), ''),
        review_decision = null
    where id = p_request_id;
    return;
  end if;

  if nullif(trim(p_review_reason), '') is null then
    raise exception 'A review reason is required';
  end if;
  v_review_decision := case when p_decision = 'needs_changes' then 'needs_changes' else 'denied' end;

  update public.organization_change_requests
  set status = 'rejected',
      rejection_reason = trim(p_review_reason),
      review_decision = v_review_decision,
      reviewed_by_name = nullif(trim(p_reviewer_name), ''),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = p_request_id and status = 'pending';
  if not found then
    raise exception 'Organization update not found or not pending';
  end if;
end;
$$;

revoke all on function public.review_organization_submission(uuid, text, text, text) from public;
revoke all on function public.review_organization_change_request(uuid, text, text, text) from public;
grant execute on function public.review_organization_submission(uuid, text, text, text) to authenticated;
grant execute on function public.review_organization_change_request(uuid, text, text, text) to authenticated;
