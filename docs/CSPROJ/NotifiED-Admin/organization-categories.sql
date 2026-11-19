-- Ensure the organization categories match the four categories in the SAO Primer.
-- Existing organization rows are not reassigned by this script.

insert into public.organization_categories (name)
select category.name
from (values
  ('Academic'),
  ('Performing Arts Group'),
  ('Socio-civic'),
  ('Special Interest Organizations')
) as category(name)
where not exists (
  select 1
  from public.organization_categories existing
  where existing.name = category.name
);
