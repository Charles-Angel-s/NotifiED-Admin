# Remote push notification setup

The mobile app is wired to register this installation's Expo push token, let the student opt in or out, open event/organization destinations from a tapped notification, and receive messages sent by the Supabase dispatcher.

## 1. Apply the database migration

Run `push-notifications.sql` in the SQL Editor of the existing NotifiED Supabase project. It creates an owner-protected device-token table, a private delivery queue, and triggers for published campus events and organizations. A scheduled job queues reminders for registered events and saved events whose registration closes within 24 hours.

The migration assumes the existing schema has `student`, `events`, `event_organizers`, `organizations`, `event_registrations`, `student_saved_events`, and `student_followed_organizations` with the columns used in the mobile app.

## 2. Deploy the dispatcher

Install/use the Supabase CLI, then run these commands from `docs/CSPROJ/supabase` so the CLI uses this project's `config.toml`. Link it to the existing project if it is not already linked. Generate a long random secret and set it as an Edge Function secret; do not put it in the mobile app or commit it:

```sh
cd docs/CSPROJ/supabase
supabase link --project-ref YOUR_PROJECT_REF
supabase secrets set PUSH_DISPATCH_SECRET="YOUR_LONG_RANDOM_SECRET" --project-ref YOUR_PROJECT_REF
supabase functions deploy dispatch-push --project-ref YOUR_PROJECT_REF
```

The function uses Supabase's server-side `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` environment variables. Its endpoint has JWT verification disabled in `docs/CSPROJ/supabase/config.toml`, and it independently checks the `x-push-dispatch-secret` header. Only the scheduled database job should call it.

## 3. Schedule delivery in Supabase

In Supabase Vault, store the project URL and the same random dispatch secret. The commented setup block at the bottom of `push-notifications.sql` shows the Vault secret names and a `pg_cron` job that calls the function every minute. Run that setup only after the function is deployed and both Vault secrets exist. Never put the service-role key in Vault for this job or in the app; the function already receives it from Supabase.

## 4. Configure Android Firebase and push credentials

In Firebase, create or select a Firebase project and register an Android app with package name `com.catenkosteam.notifiedapp`. Download its `google-services.json` file into `docs/CSPROJ/NotifiED-Mobile/`. Add this setting inside the `android` object in `app.json`:

```json
"googleServicesFile": "./google-services.json"
```

The Firebase config file contains client identifiers. The service-account key is a separate, sensitive file: in Firebase **Project settings → Service accounts**, generate a private key for FCM v1. From the mobile project directory, run `eas credentials --platform android`, choose the matching EAS Android app, then upload the service-account JSON under the FCM V1 push credential option. Keep that service-account JSON private and out of source control.

Expo requires both the Android Firebase app config and the FCM V1 service-account credential for Android remote push. See [Expo's FCM credential guide](https://docs.expo.dev/push-notifications/fcm-credentials/).

## 5. Build and install a new APK

Build a new APK after the Expo Notifications plugin was added:

```sh
cd docs/CSPROJ/NotifiED-Mobile
eas credentials --platform android
eas build --platform android --profile preview
```

Install that APK, sign in, open Notifications, and tap **Enable**. Remote push requires a development/release build; Expo Go is not a valid Android remote-push test target for this app's SDK. You can still distribute a later APK update with the completed AI and push features.

## Notification behavior

- A newly published general event notifies students who have push enabled.
- An approved organization event notifies students; the message identifies a followed host when applicable.
- A newly published organization notifies students with push enabled.
- Profile changes notify students who follow that organization.
- Registered event start and saved-event registration deadline reminders are sent when they fall within 24 hours.
- Tapping an event or organization notification opens the relevant app destination.

Remote push depends on the database migration, deployed function, scheduled job, and EAS FCM credentials. The app's existing in-app notification center remains available separately.
