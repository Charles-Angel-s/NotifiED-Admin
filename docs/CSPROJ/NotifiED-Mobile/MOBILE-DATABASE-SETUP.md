# Separate Supabase projects for NotifiED

The **admin project** owns approvals, published events and organizations, reference catalogs, and media. The **mobile project** owns student profiles, registrations, saved events, and followed organizations. Published campus data is copied to the mobile project through a server-to-server job. The mobile app and its agentic chatbot read the mobile project.

## ERD and compatibility decisions

- The seven application tables in `public` are `student`, `event`, `organization`, `event_organizer`, `event_registration`, `student_saved_events`, and `student_followed_organizations`. The last two names match the existing code and the truncated diagram labels.
- IDs remain `CHAR(36)`. PostgreSQL has no `DATETIME` or `TINYINT`. The schema uses `timestamptz` to preserve the existing instants and `smallint` constrained to 0 or 1 for flags. The diagram's `TEXT(100)` is a `varchar(100)`. The diagram clips some lengths. This implementation uses 20 for `organization_role`, 50 for `attendee_student_number`, and 100 for `organization.school_code`. Confirm these in the original model before production deployment.
- The ERD stores labels and codes on the corresponding rows. The admin source remains normalized. The import resolves the existing category, venue, school, and program relationships. The registration row keeps the submitted attendee snapshot. A unique event/student pair prevents duplicate bookings.
- School and program picker options, authorized announcements, and full approved contact, officer, and social-link lists are cached in one private catalog row and exposed through read-only views. The corresponding organization columns hold a representative value if it fits. Program restrictions are comma-separated within `CHAR(50)` or have an `@catalog` marker for an exact list in the private cache. Year restrictions fit in the ERD field. Sync rejects oversized core data rather than trimming it. Owner-protected device tokens and the delivery queue are in the same private schema to support existing remote push features.
- Rows can exist before any child records are created. Foreign keys require a parent for every link and registration. A withdrawn event becomes cancelled and remains readable to students who registered for it or saved it. A removed organization becomes inactive.
- The database normalizes academic labels from approved program codes. The registration function checks account ownership, profile-based eligibility, the deadline, and capacity in a transaction. The student's program and year remain editable through the existing profile flow. The app still allows attendee edits before confirmation. Administrative registration-question definitions stay with the admin project and are outside the current mobile form.

## 1. Prepare the dedicated mobile project

1. Confirm the mobile and admin project references are different. Keep the existing app release on the current project while preparing and testing the replacement.
2. Apply these SQL files in order in the **new, empty mobile project** SQL Editor. Use `NotifiED-Mobile/mobile-only-schema.sql`, `catalog-snapshot-read-policy.sql`, `mobile-read-api.sql`, `apply-mobile-catalog.sql`, `push-notifications.sql`, then `event-change-notices.sql`. If the mobile project is already set up and the School picker is empty despite a successful sync, apply just `catalog-snapshot-read-policy.sql` to that project and reopen the app. Leave the dispatcher schedule disabled until cutover.
3. Configure the mobile project's Supabase Auth Azure provider with the Microsoft client ID and tenant used by the mobile app. Disable email/password and anonymous sign-in if the project uses only Microsoft accounts. Verify Microsoft sign-in with a test student account. Profile creation requires the signed-in account?s campus email. The mobile app uses project-local sessions. Existing users sign in again after the change.
4. On the **existing admin project**, apply `NotifiED-Admin/export-mobile-catalog.sql`. The export uses the approved organization officer directory if it exists. For announcements, review the source policy and expose only student-visible rows in a service-role-only `public.mobile_public_announcements` view with `announcement_id,title,content,created_at`. The feed is empty until that view exists. For example, if the source table contains published campus-wide announcements exclusively:

   ```sql
   create view public.mobile_public_announcements with (security_invoker = true) as
   select announcement_id, title, content, created_at from public.announcement;
   revoke all on public.mobile_public_announcements from public, anon, authenticated;
   grant select on public.mobile_public_announcements to service_role;
   ```

5. Configure the Edge Function secrets in the respective projects. Use distinct random values for the dispatch secret and ingest secret. The ingest secret is shared by the two functions. Each function uses its own project's built-in service credential.

   | Supabase project | Function | Secrets |
   |---|---|---|
   | Admin | `sync-mobile-catalog` | `MOBILE_SUPABASE_URL`, `MOBILE_CATALOG_DISPATCH_SECRET`, `MOBILE_CATALOG_INGEST_SECRET` |
   | Mobile | `receive-mobile-catalog` | `MOBILE_CATALOG_INGEST_SECRET` |
   | Mobile | `ai-event-assistant` | Existing OpenRouter settings |
   | Mobile | `dispatch-push` | Existing push settings for the new project |

6. Deploy from the `docs/CSPROJ` directory, which contains the `supabase` directory. Enter the real project references. The reference is the part before `.supabase.co` in the default project URL.

   ```powershell
   $mobileRef = (Read-Host 'Paste the Mobile project ref').Trim()
   $adminRef = (Read-Host 'Paste the Admin project ref').Trim()
   if ($mobileRef -notmatch '^[a-z0-9]{20}$' -or $adminRef -notmatch '^[a-z0-9]{20}$' -or $mobileRef -eq $adminRef) {
       throw 'Enter two different project refs, each 20 characters.'
   }
   npx supabase@latest functions deploy receive-mobile-catalog "--remote=$mobileRef" --no-verify-jwt
   npx supabase@latest functions deploy sync-mobile-catalog "--remote=$adminRef" --no-verify-jwt
   npx supabase@latest functions deploy ai-event-assistant "--remote=$mobileRef"
   npx supabase@latest functions deploy dispatch-push "--remote=$mobileRef" --no-verify-jwt
   ```

   The catalog functions authenticate their own POST requests through their respective secret headers. Make an initial POST to the admin project's `/functions/v1/sync-mobile-catalog` using the `x-catalog-dispatch-secret` header from a trusted terminal. A successful new snapshot returns `{"applied":true}`.

7. Schedule the same POST in the **admin project**. Use a Vault secret named `notified_catalog_sync_url` for the full admin function URL and another named `notified_catalog_dispatch_secret` for the dispatch secret.

   ```sql
   create extension if not exists pg_cron;
   create extension if not exists pg_net with schema extensions;

   select cron.schedule('notified-sync-mobile-catalog', '* * * * *', $job$
     select net.http_post(
       url := endpoint.decrypted_secret,
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'x-catalog-dispatch-secret', credential.decrypted_secret
       ),
       body := '{}'::jsonb,
       timeout_milliseconds := 30000
     )
     from vault.decrypted_secrets endpoint
     cross join vault.decrypted_secrets credential
     where endpoint.name = 'notified_catalog_sync_url'
       and credential.name = 'notified_catalog_dispatch_secret';
   $job$);
   ```

   The schedule sends requests once both Vault entries are present. Check the Edge Function logs for delivery and validation errors. Each run is transactional. A failed snapshot leaves the last imported catalog available. Older snapshots are ignored. A published change appears after the next successful sync. The job copies catalog records only. Poster and logo URLs remain served by the admin project's existing Storage buckets.

## 2. Migrate existing student activity if required

Do this in a controlled cutover window after verifying the import in staging. Back up the source and pause mobile writes to it before the final export. Preserve each migrated student's Auth UUID and provider identity in the mobile project. Use the [Supabase Auth migration guidance](https://supabase.com/kb/troubleshooting/migrating-auth-users-between-projects) to plan a **student-only** transfer. Match accounts to the source student profiles in staging before migrating real records. Admin-only identities and old Auth sessions remain in the source.

Run the scripts from a private directory with UTF-8 psql client encoding. Supply the absolute repository paths and use privileged database connections for these one-time operations.

```powershell
$env:PGCLIENTENCODING = 'UTF8'
psql "$env:NOTIFIED_SOURCE_DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 -f 'ABSOLUTE_PATH_TO/export-mobile-student-data.sql' -o mobile-student-data.json
psql "$env:NOTIFIED_MOBILE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f 'ABSOLUTE_PATH_TO/import-mobile-student-data.sql'
```

The import assumes the destination already has the published event and organization IDs, migrated student Auth IDs, and an empty student table. A missing parent, invalid academic record, or out-of-range value causes the transaction to fail. Resolve discrepancies at the source or in the reviewed migration mapping. Compare row totals and sample student records before release. The transfer file contains student personal data and belongs outside the repository. For a fresh demo, skip this transfer and create test student profiles in the mobile app.

## 3. Finish cutover and verify

1. Set `NotifiED-Mobile/.env` to the mobile project's `EXPO_PUBLIC_SUPABASE_URL` and public `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Set the corresponding EAS build environment and rebuild/release the mobile app. Leave the Admin app configured for the admin project.
2. Test Microsoft sign-in, onboarding and profile edits, event browsing, QR lookup, eligibility, a full event, repeat registration, bookmarks, follows, the dashboard and calendar, and in-app notifications. Use two test accounts to verify that neither can read the other's profile, registrations, bookmarks, follows, or push token.
3. Approve a test event or organization from Admin and check that the mobile build receives it after sync. Verify an update and a cancellation while retaining a test student's booking. Test the agentic chatbot against the same catalog and open its registration review action.
4. Follow `PUSH-NOTIFICATIONS-SETUP.md` to enable the new dispatcher. Re-enable push on a test installation and check a reminder and a notification tap. Existing device tokens are project-local operational data. Coordinate the old and new push schedules to avoid duplicate sends.
5. Keep the old data available under restricted access during verification. Plan the mobile release and rollback window together. Reverting app configuration after students have started writing to the new project requires reconciling those new registrations and other changes first.
