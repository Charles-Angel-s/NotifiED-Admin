-- Apply after organization-contacts-social-migration.sql and admin-review-decisions.sql.
-- Allows only the original organizer to revise their own organization submission
-- after Admin requests changes. All fields and child rows update atomically.

create or replace function public.resubmit_organization_submission(
  p_submission_id uuid,
  p_name text,
  p_description text,
  p_goals text,
  p_category_id smallint,
  p_school_id smallint,
  p_logo_url text,
  p_contacts jsonb,
  p_social_links jsonb,
  p_officers jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  submission organization_submissions%rowtype;
begin
  if auth.uid() is null or not public.is_organizer() then
    raise exception 'Organizers only';
  end if;

  select * into submission
  from public.organization_submissions
  where id = p_submission_id
  for update;

  if not found
     or submission.submitted_by <> auth.uid()
     or submission.status <> 'rejected'
     or submission.review_decision <> 'needs_changes' then
    raise exception 'This organization submission is not eligible for resubmission';
  end if;

  if nullif(trim(p_name), '') is null
     or nullif(trim(p_description), '') is null
     or nullif(trim(p_goals), '') is null
     or p_category_id is null then
    raise exception 'Name, description, goals, and category are required';
  end if;

  if p_contacts is null
     or jsonb_typeof(p_contacts) <> 'array'
     or jsonb_array_length(p_contacts) = 0
     or exists (
       select 1
       from jsonb_array_elements(p_contacts) as contact(item)
       where nullif(trim(contact.item->>'email'), '') is null
     ) then
    raise exception 'Add at least one contact with an email address';
  end if;

  if p_social_links is null or jsonb_typeof(p_social_links) <> 'array'
     or p_officers is null or jsonb_typeof(p_officers) <> 'array' then
    raise exception 'Contacts, social links, and officers must be submitted as lists';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_social_links) as link(item)
    where nullif(trim(link.item->>'platform'), '') is null
       or nullif(trim(link.item->>'url'), '') is null
  ) then
    raise exception 'Each social link needs a platform and URL';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_officers) as officer(item)
    where nullif(trim(officer.item->>'name'), '') is null
       or nullif(trim(officer.item->>'position'), '') is null
  ) then
    raise exception 'Each officer needs a name and position';
  end if;

  update public.organization_submissions
  set name = trim(p_name),
      description = trim(p_description),
      goals = trim(p_goals),
      category_id = p_category_id,
      school_id = p_school_id,
      logo_url = nullif(trim(p_logo_url), ''),
      status = 'pending',
      rejection_reason = null,
      review_decision = null,
      reviewed_by = null,
      reviewed_by_name = null,
      reviewed_at = null,
      submitted_at = now()
  where id = p_submission_id;

  delete from public.organization_submission_contacts where submission_id = p_submission_id;
  insert into public.organization_submission_contacts
    (submission_id, name, position, email, phone, sort_order)
  select p_submission_id,
         nullif(trim(item->>'name'), ''),
         nullif(trim(item->>'position'), ''),
         trim(item->>'email'),
         nullif(trim(item->>'phone'), ''),
         (ordinality - 1)::smallint
  from jsonb_array_elements(p_contacts) with ordinality as contact(item, ordinality);

  delete from public.organization_submission_social_links where submission_id = p_submission_id;
  insert into public.organization_submission_social_links
    (submission_id, platform, url, sort_order)
  select p_submission_id,
         trim(item->>'platform'),
         trim(item->>'url'),
         (ordinality - 1)::smallint
  from jsonb_array_elements(p_social_links) with ordinality as link(item, ordinality);

  delete from public.organization_submission_officers where submission_id = p_submission_id;
  insert into public.organization_submission_officers
    (submission_id, student_id, name, position)
  select p_submission_id, null, trim(item->>'name'), trim(item->>'position')
  from jsonb_array_elements(p_officers) as officer(item);
end;
$$;

revoke all on function public.resubmit_organization_submission(
  uuid, text, text, text, smallint, smallint, text, jsonb, jsonb, jsonb
) from public;
grant execute on function public.resubmit_organization_submission(
  uuid, text, text, text, smallint, smallint, text, jsonb, jsonb, jsonb
) to authenticated;
