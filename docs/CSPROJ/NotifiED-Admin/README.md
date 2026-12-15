# NotifiED Portal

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
