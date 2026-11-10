-- Apply after the original NotifiED schema. Replaces single contact_email and
-- social_url columns with normalized one-to-many tables.

create table public.organization_submission_contacts (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.organization_submissions(id) on delete cascade,
  name          text,
  position      text,
  email         text not null,
  phone         text,
  sort_order    smallint not null default 0
);

create table public.organization_submission_social_links (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.organization_submissions(id) on delete cascade,
  platform      text not null,
  url           text not null,
  sort_order    smallint not null default 0
);

create table public.organization_contacts (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name            text,
  position        text,
  email           text not null,
  phone           text,
  sort_order      smallint not null default 0
);

create table public.organization_social_links (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  platform        text not null,
  url             text not null,
  sort_order      smallint not null default 0
);

create table public.organization_change_request_contacts (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.organization_change_requests(id) on delete cascade,
  name        text,
  position    text,
  email       text not null,
  phone       text,
  sort_order  smallint not null default 0
);

create table public.organization_change_request_social_links (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.organization_change_requests(id) on delete cascade,
  platform    text not null,
  url         text not null,
  sort_order  smallint not null default 0
);

create index organization_submission_contacts_submission_idx
  on public.organization_submission_contacts (submission_id, sort_order);
create index organization_submission_social_submission_idx
  on public.organization_submission_social_links (submission_id, sort_order);
create index organization_contacts_org_idx
  on public.organization_contacts (organization_id, sort_order);
create index organization_social_links_org_idx
  on public.organization_social_links (organization_id, sort_order);
create index organization_change_contacts_request_idx
  on public.organization_change_request_contacts (request_id, sort_order);
create index organization_change_social_request_idx
  on public.organization_change_request_social_links (request_id, sort_order);

-- Preserve existing data before dropping the single-value columns.
insert into public.organization_submission_contacts (submission_id, email, sort_order)
select id, contact_email, 0
from public.organization_submissions
where contact_email is not null;

insert into public.organization_submission_social_links (submission_id, platform, url, sort_order)
select id,
       case
         when social_url ilike '%instagram.com%' then 'Instagram'
         when social_url ilike '%tiktok.com%' then 'TikTok'
         when social_url ilike '%facebook.com%' then 'Facebook'
         when social_url ilike '%youtube.com%' or social_url ilike '%youtu.be%' then 'YouTube'
         when social_url ilike '%linkedin.com%' then 'LinkedIn'
         when social_url ilike '%x.com%' or social_url ilike '%twitter.com%' then 'X'
         else 'Other'
       end,
       social_url,
       0
from public.organization_submissions
where nullif(trim(social_url), '') is not null;

insert into public.organization_contacts (organization_id, email, sort_order)
select id, contact_email, 0
from public.organizations
where contact_email is not null;

insert into public.organization_social_links (organization_id, platform, url, sort_order)
select id,
       case
         when social_url ilike '%instagram.com%' then 'Instagram'
         when social_url ilike '%tiktok.com%' then 'TikTok'
         when social_url ilike '%facebook.com%' then 'Facebook'
         when social_url ilike '%youtube.com%' or social_url ilike '%youtu.be%' then 'YouTube'
         when social_url ilike '%linkedin.com%' then 'LinkedIn'
         when social_url ilike '%x.com%' or social_url ilike '%twitter.com%' then 'X'
         else 'Other'
       end,
       social_url,
       0
from public.organizations
where nullif(trim(social_url), '') is not null;

alter table public.organization_change_requests
  add column replaces_contacts boolean not null default false,
  add column replaces_social_links boolean not null default false;

insert into public.organization_change_request_contacts (request_id, email, sort_order)
select id, proposed_contact_email, 0
from public.organization_change_requests
where proposed_contact_email is not null;

insert into public.organization_change_request_social_links (request_id, platform, url, sort_order)
select id,
       case
         when proposed_social_url ilike '%instagram.com%' then 'Instagram'
         when proposed_social_url ilike '%tiktok.com%' then 'TikTok'
         when proposed_social_url ilike '%facebook.com%' then 'Facebook'
         when proposed_social_url ilike '%youtube.com%' or proposed_social_url ilike '%youtu.be%' then 'YouTube'
         when proposed_social_url ilike '%linkedin.com%' then 'LinkedIn'
         when proposed_social_url ilike '%x.com%' or proposed_social_url ilike '%twitter.com%' then 'X'
         else 'Other'
       end,
       proposed_social_url,
       0
from public.organization_change_requests
where nullif(trim(proposed_social_url), '') is not null;

update public.organization_change_requests
set replaces_contacts = proposed_contact_email is not null,
    replaces_social_links = proposed_social_url is not null;

-- Drop the old check that depended on the single contact/social columns.
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.organization_change_requests'::regclass
      and contype = 'c'
      and (pg_get_constraintdef(oid) ilike '%proposed_contact_email%'
        or pg_get_constraintdef(oid) ilike '%proposed_social_url%')
  loop
    execute format('alter table public.organization_change_requests drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.organization_submissions
  drop column contact_email,
  drop column social_url;
alter table public.organizations
  drop column contact_email,
  drop column social_url;
alter table public.organization_change_requests
  drop column proposed_contact_email,
  drop column proposed_social_url;

alter table public.organization_change_requests
  add constraint organization_change_requests_has_changes check (
    replaces_officers
    or replaces_contacts
    or replaces_social_links
    or num_nonnulls(
      proposed_name,
      proposed_description,
      proposed_goals,
      proposed_category_id,
      proposed_school_id,
      proposed_logo_url
    ) > 0
  );

alter table public.organization_submission_contacts enable row level security;
alter table public.organization_submission_social_links enable row level security;
alter table public.organization_contacts enable row level security;
alter table public.organization_social_links enable row level security;
alter table public.organization_change_request_contacts enable row level security;
alter table public.organization_change_request_social_links enable row level security;

grant select, insert on public.organization_submission_contacts to authenticated;
grant select, insert on public.organization_submission_social_links to authenticated;
grant select on public.organization_contacts to authenticated;
grant select on public.organization_social_links to authenticated;
grant select, insert on public.organization_change_request_contacts to authenticated;
grant select, insert on public.organization_change_request_social_links to authenticated;

create policy org_submission_contacts_select on public.organization_submission_contacts
for select to authenticated using (
  is_admin() or exists (
    select 1 from public.organization_submissions s
    where s.id = submission_id and s.submitted_by = auth.uid()
  )
);
create policy org_submission_contacts_insert on public.organization_submission_contacts
for insert to authenticated with check (
  exists (
    select 1 from public.organization_submissions s
    where s.id = submission_id and s.submitted_by = auth.uid() and s.status = 'pending'
  )
);

create policy org_submission_social_select on public.organization_submission_social_links
for select to authenticated using (
  is_admin() or exists (
    select 1 from public.organization_submissions s
    where s.id = submission_id and s.submitted_by = auth.uid()
  )
);
create policy org_submission_social_insert on public.organization_submission_social_links
for insert to authenticated with check (
  exists (
    select 1 from public.organization_submissions s
    where s.id = submission_id and s.submitted_by = auth.uid() and s.status = 'pending'
  )
);

create policy organization_contacts_directory_read on public.organization_contacts
for select to authenticated using (true);
create policy organization_social_links_directory_read on public.organization_social_links
for select to authenticated using (true);

create policy org_change_contacts_select on public.organization_change_request_contacts
for select to authenticated using (is_admin() or is_organizer());
create policy org_change_contacts_insert on public.organization_change_request_contacts
for insert to authenticated with check (
  exists (
    select 1 from public.organization_change_requests r
    where r.id = request_id and r.submitted_by = auth.uid() and r.status = 'pending'
  )
);

create policy org_change_social_select on public.organization_change_request_social_links
for select to authenticated using (is_admin() or is_organizer());
create policy org_change_social_insert on public.organization_change_request_social_links
for insert to authenticated with check (
  exists (
    select 1 from public.organization_change_requests r
    where r.id = request_id and r.submitted_by = auth.uid() and r.status = 'pending'
  )
);

create or replace function public.approve_organization_submission(p_submission_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  s       organization_submissions%rowtype;
  new_org uuid;
begin
  if not is_admin() then raise exception 'Admins only'; end if;

  select * into s from organization_submissions where id = p_submission_id for update;
  if not found or s.status <> 'pending' then
    raise exception 'Submission not found or not pending';
  end if;
  if not exists (
    select 1 from organization_submission_contacts where submission_id = s.id
  ) then
    raise exception 'An organization must have at least one contact';
  end if;

  insert into organizations
    (submission_id, name, description, goals, category_id, school_id, logo_url)
  values
    (s.id, s.name, s.description, s.goals, s.category_id, s.school_id, s.logo_url)
  returning id into new_org;

  insert into organization_officers (organization_id, student_id, name, position)
  select new_org, student_id, name, position
  from organization_submission_officers where submission_id = s.id;

  insert into organization_contacts (organization_id, name, position, email, phone, sort_order)
  select new_org, name, position, email, phone, sort_order
  from organization_submission_contacts where submission_id = s.id;

  insert into organization_social_links (organization_id, platform, url, sort_order)
  select new_org, platform, url, sort_order
  from organization_submission_social_links where submission_id = s.id;

  update organization_submissions
  set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
  where id = s.id;

  return new_org;
end $$;

create or replace function public.approve_organization_change_request(p_request_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r organization_change_requests%rowtype;
begin
  if not is_admin() then raise exception 'Admins only'; end if;

  select * into r from organization_change_requests where id = p_request_id for update;
  if not found or r.status <> 'pending' then
    raise exception 'Request not found or not pending';
  end if;

  update organizations set
    name        = coalesce(r.proposed_name, name),
    description = coalesce(r.proposed_description, description),
    goals       = coalesce(r.proposed_goals, goals),
    category_id = coalesce(r.proposed_category_id, category_id),
    school_id   = coalesce(r.proposed_school_id, school_id),
    logo_url    = coalesce(r.proposed_logo_url, logo_url),
    updated_at  = now()
  where id = r.organization_id;

  if r.replaces_officers then
    delete from organization_officers where organization_id = r.organization_id;
    insert into organization_officers (organization_id, student_id, name, position)
    select r.organization_id, student_id, name, position
    from organization_change_request_officers where request_id = r.id;
  end if;

  if r.replaces_contacts then
    if not exists (
      select 1 from organization_change_request_contacts where request_id = r.id
    ) then
      raise exception 'An organization must have at least one contact';
    end if;
    delete from organization_contacts where organization_id = r.organization_id;
    insert into organization_contacts (organization_id, name, position, email, phone, sort_order)
    select r.organization_id, name, position, email, phone, sort_order
    from organization_change_request_contacts where request_id = r.id;
  end if;

  if r.replaces_social_links then
    delete from organization_social_links where organization_id = r.organization_id;
    insert into organization_social_links (organization_id, platform, url, sort_order)
    select r.organization_id, platform, url, sort_order
    from organization_change_request_social_links where request_id = r.id;
  end if;

  update organization_change_requests
  set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
  where id = r.id;
end $$;
