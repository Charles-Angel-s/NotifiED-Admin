-- Undo the accidental approval shown in the admin workspace screenshot.
-- This returns the submission to the pending queue and removes its published
-- organization row. Related organization contacts/officers/social links cascade.
-- The script stops without changes if an event already references this org.

do $$
declare
  target_org_id uuid;
  target_submission_id uuid;
begin
  select id, submission_id
    into target_org_id, target_submission_id
  from public.organizations
  where lower(name) = lower('Gaming Genesis')
  for update;

  if not found then
    raise exception 'Gaming Genesis is not currently in public.organizations';
  end if;

  if exists (select 1 from public.event_organizers where organization_id = target_org_id)
     or exists (select 1 from public.event_submission_organizations where organization_id = target_org_id) then
    raise exception 'Gaming Genesis is linked to an event; no rows were changed';
  end if;

  update public.organization_submissions
  set status = 'pending',
      rejection_reason = null,
      review_decision = null,
      reviewed_by = null,
      reviewed_by_name = null,
      reviewed_at = null
  where id = target_submission_id;

  delete from public.organizations where id = target_org_id;
end $$;
