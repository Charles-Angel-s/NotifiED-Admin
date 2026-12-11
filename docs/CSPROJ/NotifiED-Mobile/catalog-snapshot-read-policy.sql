-- Apply on the mobile project after the core schema.
-- Only signed-in users may read the published catalog used by the mobile views.
begin;

alter table mobile_private.catalog_snapshot enable row level security;
drop policy if exists read_published_catalog on mobile_private.catalog_snapshot;
create policy read_published_catalog on mobile_private.catalog_snapshot
  for select to authenticated using (singleton);

commit;
