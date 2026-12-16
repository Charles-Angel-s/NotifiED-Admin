# React + TypeScript + Vite

## Local event-change demo

The app expects a `.env` file in this folder with `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_DEMO_EMAIL`, and `VITE_DEMO_PASSWORD`. Keep it local; the demo credentials are bundled into the Vite client and must only be a disposable staging account. Start the app with `npm run dev`, then follow [event-change-requests-manual-test.md](./event-change-requests-manual-test.md) for the organizer reschedule, admin approval, organizer cancellation, and SQL verification steps.

The staging-only fixture script [demo-fixtures.sql](./demo-fixtures.sql) creates the organizer submissions, published events, and two registration rows using fixed IDs. It requires an existing organizer Auth UUID and two existing student IDs.

## Check an existing database before migration

Run the read-only [event-change-requests-preflight.sql](./event-change-requests-preflight.sql) in staging before applying the migration. It reports columns, defaults, nullability, and constraints for `events` and `event_change_requests`.

The migration is repeatable for its `create if not exists`, `add column if not exists`, indexes, and `create or replace function` statements. It also converts legacy request statuses and constraints, so do not assume it is safe for every existing table shape. Compare the preflight output with the request fields below. The migration maps legacy `rejected` to `denied`, or to `needs_changes` when `review_decision` says so; other legacy status values must be reconciled explicitly. If old request columns are `NOT NULL` without defaults and are not populated by the new RPC, adapt the RPC insert/update to preserve those requirements. The migration now stops instead of dropping an `events` status check that does not mention `cancelled`; update that specific check in staging to retain its existing allowed statuses plus `cancelled`, then rerun. Review any dependencies before changing status column types.

## Organization review decisions

Apply [organization-review-decisions.sql](./organization-review-decisions.sql) after [organization-contacts-social-migration.sql](./organization-contacts-social-migration.sql) and [admin-review-decisions.sql](./admin-review-decisions.sql). It adds admin-only RPCs for approving, denying, and requesting changes on organization submissions and organization update requests. Decisions and reviewer details are saved within the database functions, so the portal does not need direct admin `UPDATE` access to those tables.

## Published event change requests

Apply [event-change-requests.sql](./event-change-requests.sql) after the core event schema, role helper functions (`is_organizer()` and `is_admin()`), and the event submission tables exist. The migration creates or upgrades `public.event_change_requests`, adds the `cancelled` event status, and installs these server-side RPCs:

- `submit_event_change_request(event_id, request_type, proposed_changes, reason, request_id)` creates a request or revises a request returned with `needs_changes`.
- `review_event_change_request(request_id, decision, review_reason)` atomically records the decision and, on approval, updates the same event row. Cancellation only changes its status; registrations remain untouched.

Request fields are `id`, `event_id`, `requested_by`, `request_type` (`edit`, `reschedule`, or `cancel`), `proposed_changes` (JSONB), `reason`, `status` (`pending`, `approved`, `denied`, or `needs_changes`), `reviewer_id`, `review_reason`, `reviewed_at`, `created_at`, and `updated_at`. Proposed JSON uses event column names such as `title`, `description`, `start_datetime`, `end_datetime`, `venue_name`, and `venue_details`.

To exercise the flow, publish an event from an organizer workspace, open **My event requests**, and send a **Reschedule** request with a reason. Sign in to the admin workspace and approve it from **Event change review queue**. Return to the organizer workspace and send a **Cancel** request for that same event; approve it as admin and verify the event remains present with status `cancelled`. The server also rejects past reschedules, invalid time formats, registration deadlines after the event start, and overlapping events at the same venue.

For RPC edge cases and expected failure results, follow [event-change-requests-manual-test.md](./event-change-requests-manual-test.md) in a disposable staging project.

### Assumptions

- Organizer ownership follows `events.submission_id -> event_submissions.submitted_by`.
- The existing `is_organizer()` and `is_admin()` helpers are the server-side role checks; account and RLS setup remain with the permissions workstream.
- Event date/time inputs and request payloads use Manila local time in the portal, stored as ISO timestamps.
- Older SQL references an existing `event_change_requests` table, but its original definition is not in this repo. The migration preserves legacy columns and adds the new fields; any legacy required columns without defaults must be reconciled before deployment.
- Mobile behavior, booking blocking, notifications, and AI processing remain outside this feature.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
