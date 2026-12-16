-- Run this in the Admin project's SQL Editor. It returns one JSON report.
-- Add any custom application schemas to application_schemas before running.
-- The report contains metadata and SQL definitions only. Review definitions
-- for hardcoded secrets before sharing the output.
begin transaction read only;

with application_schemas(schema_name) as (
  values ('public')
),
app_relations as (
  select c.oid, c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity,
    c.relacl, c.relowner, c.reloptions, n.nspname
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join application_schemas a on a.schema_name = n.nspname
  where c.relkind in ('r', 'p', 'v', 'm', 'f')
),
app_routines as (
  select p.*, n.nspname
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  join application_schemas a on a.schema_name = n.nspname
  where p.prokind in ('f', 'p')
    and not exists (
      select 1 from pg_depend d
      where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
    )
),
report(section, body) as (
  select 'tables_and_views', coalesce(jsonb_agg(to_jsonb(x) order by x.object_name), '[]'::jsonb)
  from (
    select format('%I.%I', r.nspname, r.relname) as object_name,
      case r.relkind
        when 'r' then 'table'
        when 'p' then 'partitioned table'
        when 'v' then 'view'
        when 'm' then 'materialized view'
        when 'f' then 'foreign table'
      end as object_type,
      pg_get_userbyid(r.relowner) as owner,
      r.relrowsecurity as rls_enabled,
      r.relforcerowsecurity as rls_forced,
      r.reloptions as options,
      case when r.relkind in ('v', 'm') then pg_get_viewdef(r.oid, true) end as view_sql,
      (
        select coalesce(jsonb_agg(jsonb_build_object(
          'name', a.attname, 'type', format_type(a.atttypid, a.atttypmod),
          'nullable', not a.attnotnull, 'default_or_generated_sql', pg_get_expr(d.adbin, d.adrelid),
          'identity', nullif(a.attidentity::text, ''), 'generated', nullif(a.attgenerated::text, '')
        ) order by a.attnum), '[]'::jsonb)
        from pg_attribute a
        left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
      ) as columns,
      (
        select coalesce(jsonb_agg(acl.privilege_type || ' to ' ||
          case when acl.grantee = 0 then 'PUBLIC' else pg_get_userbyid(acl.grantee) end
          order by acl.grantee, acl.privilege_type), '[]'::jsonb)
        from aclexplode(coalesce(r.relacl, acldefault('r', r.relowner))) acl
      ) as grants
    from app_relations r
  ) x

  union all
  select 'constraints_and_foreign_keys', coalesce(jsonb_agg(to_jsonb(x) order by x.table_name, x.constraint_name), '[]'::jsonb)
  from (
    select format('%I.%I', r.nspname, r.relname) as table_name, c.conname as constraint_name,
      pg_get_constraintdef(c.oid, true) as definition, c.convalidated as validated
    from pg_constraint c join app_relations r on r.oid = c.conrelid
  ) x

  union all
  select 'indexes', coalesce(jsonb_agg(to_jsonb(x) order by x.table_name, x.index_name), '[]'::jsonb)
  from (
    select format('%I.%I', r.nspname, r.relname) as table_name, ic.relname as index_name,
      pg_get_indexdef(i.indexrelid) as definition, i.indisvalid as valid
    from pg_index i
    join app_relations r on r.oid = i.indrelid
    join pg_class ic on ic.oid = i.indexrelid
  ) x

  union all
  select 'row_level_security_policies', coalesce(jsonb_agg(to_jsonb(p) order by p.schemaname, p.tablename, p.policyname), '[]'::jsonb)
  from pg_policies p
  where p.schemaname in (select schema_name from application_schemas)
    or p.schemaname in ('auth', 'storage')

  union all
  select 'functions_and_procedures', coalesce(jsonb_agg(to_jsonb(x) order by x.routine), '[]'::jsonb)
  from (
    select format('%I.%I(%s)', r.nspname, r.proname, pg_get_function_identity_arguments(r.oid)) as routine,
      pg_get_userbyid(r.proowner) as owner, r.prosecdef as security_definer,
      pg_get_functiondef(r.oid) as definition,
      (
        select coalesce(jsonb_agg(
          case when acl.grantee = 0 then 'PUBLIC' else pg_get_userbyid(acl.grantee) end
          order by acl.grantee), '[]'::jsonb)
        from aclexplode(coalesce(r.proacl, acldefault('f', r.proowner))) acl
        where acl.privilege_type = 'EXECUTE'
      ) as execute_grants
    from app_routines r
  ) x

  union all
  select 'triggers', coalesce(jsonb_agg(to_jsonb(x) order by x.table_name, x.trigger_name), '[]'::jsonb)
  from (
    select format('%I.%I', n.nspname, c.relname) as table_name, t.tgname as trigger_name,
      t.tgenabled as enabled_mode, pg_get_triggerdef(t.oid, true) as definition
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where not t.tgisinternal
      and (t.tgrelid in (select oid from app_relations)
        or t.tgfoid in (select oid from app_routines))
  ) x

  union all
  select 'enums', coalesce(jsonb_agg(to_jsonb(x) order by x.type_name), '[]'::jsonb)
  from (
    select format('%I.%I', n.nspname, t.typname) as type_name,
      jsonb_agg(e.enumlabel order by e.enumsortorder) as allowed_values
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    join application_schemas a on a.schema_name = n.nspname
    join pg_enum e on e.enumtypid = t.oid
    group by n.nspname, t.typname
  ) x

  union all
  select 'installed_extensions', coalesce(jsonb_agg(to_jsonb(x) order by x.name), '[]'::jsonb)
  from (
    select extname as name, extversion as version from pg_extension
  ) x
)
select jsonb_pretty(jsonb_object_agg(section, body)) as admin_database_review
from report;

commit;
