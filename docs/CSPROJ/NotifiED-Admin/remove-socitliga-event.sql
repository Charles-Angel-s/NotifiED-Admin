-- Permanently remove the published SOCITLIGA event from public.events.
-- Stops without changing rows unless exactly one event title matches.
-- Related event registrations and event links follow their foreign-key rules.
-- The original event_submissions row is retained as review history.

do $$
declare
  matching_event_ids uuid[];
  match_count integer;
  registration_count integer;
begin
  select array_agg(id), count(*)::integer
    into matching_event_ids, match_count
  from public.events
  where title ilike '%SOCITLIGA%';

  if match_count = 0 then
    raise exception 'No published event title contains SOCITLIGA; no rows were changed';
  end if;

  if match_count > 1 then
    raise exception 'Found % published event titles containing SOCITLIGA; no rows were changed. Identify the exact event first.', match_count;
  end if;

  select count(*)::integer
    into registration_count
  from public.event_registrations
  where event_id = matching_event_ids[1];

  raise notice 'Deleting SOCITLIGA event %. Its % registration row(s) will follow the foreign-key delete rule.', matching_event_ids[1], registration_count;

  delete from public.events
  where id = matching_event_ids[1];
end;
$$;
