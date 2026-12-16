begin;

-- Authorize organization request reads through the same owner/reviewer boundary
-- as event requests and submissions.
drop policy if exists org_change_select on public.organization_change_requests;
create policy org_change_select on public.organization_change_requests
  for select to authenticated
  using (submitted_by = (select auth.uid()) or (select public.is_admin()));

drop policy if exists org_change_contacts_select on public.organization_change_request_contacts;
create policy org_change_contacts_select on public.organization_change_request_contacts
  for select to authenticated
  using (exists (
    select 1 from public.organization_change_requests r
    where r.id = organization_change_request_contacts.request_id
  ));

drop policy if exists org_change_officers_select on public.organization_change_request_officers;
create policy org_change_officers_select on public.organization_change_request_officers
  for select to authenticated
  using (exists (
    select 1 from public.organization_change_requests r
    where r.id = organization_change_request_officers.request_id
  ));

drop policy if exists org_change_social_select on public.organization_change_request_social_links;
create policy org_change_social_select on public.organization_change_request_social_links
  for select to authenticated
  using (exists (
    select 1 from public.organization_change_requests r
    where r.id = organization_change_request_social_links.request_id
  ));

commit;
