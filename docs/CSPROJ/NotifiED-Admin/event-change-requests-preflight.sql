-- READ ONLY. Run in the staging Supabase SQL Editor before event-change-requests.sql.
-- No data is inserted, updated, or deleted by this check.

-- If event_change_requests is absent, this returns only the events columns.
select
  table_name,
  column_name,
  data_type,
  udt_name,
  is_nullable,
  column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in ('event_change_requests', 'events')
order by table_name, ordinal_position;

-- Review existing checks, foreign keys, and unique constraints on these tables.
select
  tc.table_name,
  tc.constraint_name,
  tc.constraint_type,
  kcu.column_name,
  ccu.table_name as references_table,
  ccu.column_name as references_column,
  cc.check_clause
from information_schema.table_constraints tc
left join information_schema.key_column_usage kcu
  on kcu.constraint_schema = tc.constraint_schema
  and kcu.constraint_name = tc.constraint_name
  and kcu.table_name = tc.table_name
left join information_schema.constraint_column_usage ccu
  on ccu.constraint_schema = tc.constraint_schema
  and ccu.constraint_name = tc.constraint_name
left join information_schema.check_constraints cc
  on cc.constraint_schema = tc.constraint_schema
  and cc.constraint_name = tc.constraint_name
where tc.table_schema = 'public'
  and tc.table_name in ('event_change_requests', 'events')
order by tc.table_name, tc.constraint_type, tc.constraint_name, kcu.ordinal_position;

-- If event_change_requests exists, inspect existing status values before applying:
-- select status, count(*) from public.event_change_requests group by status order by status;
