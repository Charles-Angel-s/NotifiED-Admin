# NotifiED Portal

## Super Admin setup

Super Admins grant or revoke Admin access for existing accounts in **User Management**. Admins review proposals. Organizer access is independent of Admin access, so a user who already has Organizer access keeps it when Admin access changes.

1. Apply [organizer-registration.sql](./organizer-registration.sql), then [super-admin-access.sql](./super-admin-access.sql) in the portal's Supabase SQL Editor. Confirm that the existing `public.admin` table accepts a new membership with the Auth user ID. The migration gives existing memberships access by default and uses the membership's current status for `public.is_admin()`.
2. Create or select a verified account in **Authentication → Users**. Copy that account's user ID and run this once in the SQL Editor to assign Super Admin access.

   ```sql
   insert into portal_private.super_admin (user_id)
   values ('REPLACE_WITH_AUTH_USER_UUID')
   on conflict (user_id) do nothing;
   ```

3. Open `/super-admin` on the portal's domain and sign in with your Super Admin account. The deployed host must serve the portal's `index.html` for direct requests to `/super-admin`.
4. In **User Management**, search for a verified user by their full email address and select **Grant Admin access**. Use **Current admins** to review or revoke grants.
5. In a test project, confirm that Admin and Organizer accounts are denied on `/super-admin`. Confirm that the promoted user can open the Admin workspace, then revoke Admin access and confirm that the user can no longer open it or submit a review. Before rollout, check that the project's review policies and functions use `public.is_admin()` for Admin access.

## Organizer signup

The portal uses Supabase Auth and the existing `organizer` and `admin` tables. A student signs up with a valid email address and password, opens the confirmation link from their inbox, and signs in as Organizer. The portal activates the organizer membership through the database on the first verified sign-in.

### Configure the portal project

1. In the portal Supabase project, confirm that `public.organizer.user_id` and `public.admin.user_id` refer to Auth user IDs and that an organizer record can be created with `user_id` alone. Confirm that `public.is_organizer()` and `public.is_admin()` authorize the respective memberships. The base schema is managed in Supabase and is a prerequisite for the portal SQL files.
2. Apply [organizer-registration.sql](./organizer-registration.sql) in the SQL Editor. Client roles can read only their own membership and have no write grants on either role table. The activation function checks the current Auth user and grants only organizer membership.
3. Enable email/password signup and **Confirm email**. Use the default **Confirm sign up** template with the confirmation link and set the Supabase Auth Site URL to the portal URL. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates)
4. For delivery to users outside the Supabase project team, configure custom SMTP. Keep Supabase Auth verification and sending limits enabled. The portal shows a 60 second resend countdown. Auth enforces expiry and limits requests on the server. [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits) · [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
5. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local` or the deployment environment. Use a public anon or publishable key. Remove the old `VITE_DEMO_EMAIL` and `VITE_DEMO_PASSWORD` variables from deployment configuration and rotate the demo password if an earlier bundle exposed it.

### Verify in a test project

- Register with an email address you control that is new to the portal. Check the signup email for the confirmation link. Before opening the link, check that password sign-in fails and that the Auth user has no organizer membership.
- Open the confirmation link, return to the portal, and sign in as Organizer. Check that the organizer membership is created once. If the link expires, request a fresh email after the cooldown and use the link from the latest email.
- Sign in as Organizer, then try signing in as Admin with the same credentials. Check that the account can read only its own membership and that the database denies direct organizer and admin role writes.
- Submit a duplicate email and an invalid email address. Check that no additional organizer membership is created.

Run `npm ci`, `npm run lint`, and `npm run build` from this directory.

## React + TypeScript + Vite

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
