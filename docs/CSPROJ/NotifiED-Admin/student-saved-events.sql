-- Save and unsave events from the student mobile app.
-- Students can read and change only their own saved-event rows.

create table if not exists public.student_saved_events (
  student_id uuid not null references public.student(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  saved_at timestamptz not null default now(),
  primary key (student_id, event_id)
);

alter table public.student_saved_events enable row level security;

drop policy if exists "Students read their saved events" on public.student_saved_events;
create policy "Students read their saved events"
on public.student_saved_events for select to authenticated
using (student_id = auth.uid());

drop policy if exists "Students save their own events" on public.student_saved_events;
create policy "Students save their own events"
on public.student_saved_events for insert to authenticated
with check (student_id = auth.uid());

drop policy if exists "Students remove their own saved events" on public.student_saved_events;
create policy "Students remove their own saved events"
on public.student_saved_events for delete to authenticated
using (student_id = auth.uid());

grant select, insert, delete on public.student_saved_events to authenticated;
