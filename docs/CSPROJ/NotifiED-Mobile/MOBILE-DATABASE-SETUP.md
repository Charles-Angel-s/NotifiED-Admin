# Mobile-only Supabase project

`mobile-only-schema.sql` is a fresh-project schema for the NotifiED student app. It contains student profiles and catalogs, approved organizations/events, event registration, saved/followed records, and the mobile read-only views. It leaves out announcements, admin/organizer roles, submission queues, change requests, and approval functions.

## Set up the separate project

1. Create a new Supabase project for the mobile presentation copy. This script is for a **new, empty** project; it does not alter the current shared project.
2. Run `mobile-only-schema.sql` once in that project's SQL Editor.
3. In the new project's Authentication settings, configure the sign-in provider you use in the app (Microsoft Entra ID if you are using Microsoft login). Auth users are project-specific; create the demo student account in this project. The app creates the matching `student` profile through Profile Setup.
4. Import only the campus reference and approved directory content listed below. Do not copy student profiles, registrations, follows, or saved events unless you have a clear need and permission to move that personal data.
5. Update `docs/CSPROJ/NotifiED-Mobile/.env` to use the new project's `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`, then restart Expo with its cache cleared.

## Import approved content

Use CSV exports/imports from the old project in this order, preserving IDs so references continue to match:

1. `schools`, `programs`, `organization_categories`, `event_categories`, and `venues`
2. `organizations` (export only `id,name,description,goals,category_id,school_id,logo_url,status,approved_at,updated_at`; do not export the old `submission_id`)
3. `organization_contacts`, `organization_officers`, and `organization_social_links`
4. `events` (export only the columns present in the new table; omit the old `submission_id`), then `event_organizers`, `event_eligible_programs`, and `event_eligible_year_levels`
5. Add any additional mobile-facing table only when the mobile app actually reads or writes it. Custom registration questions are currently defined on the organizer/admin side but are not used by the mobile registration form yet.

Import reference tables before the organization/event rows that reference them. To avoid moving personal information, do not import the old `student`, `event_registrations`, `student_followed_organizations`, or `student_saved_events` rows. New demo students can create their own profiles and registrations.

The logo and poster URLs may still point to the old project's Storage. The SQL creates public read-only buckets in the new project, but it does not copy image files. If you need the new project fully independent, upload the images there and update `logo_url`/`poster_url` to the new public URLs.

## App configuration and AI

The mobile client already reads the Supabase URL and anon key from `.env`; no code change is needed to point it at the new project. If you want the AI assistant, deploy `supabase/functions/ai-event-assistant` to this new project and configure its `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` secrets there as well. The model secret should be `deepseek/deepseek-v4.1-flash-1017`.

This project will not have an admin website to approve or edit content. Add or update demo organizations/events through the new project's Table Editor or SQL Editor.
