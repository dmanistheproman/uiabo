# UIABO staff portal

Live portal: https://uiabo-portal-69497.web.app

The React/Vite staff interface uses the shared Cloud Run backend. Data Engineers investigate reported results and monitor processing. System Administrators manage app users, staff accounts, permissions, feedback and audit records.

## Staff account flow

1. An active System Admin opens **Provision staff** and enters the person's full name, display name and login name.
2. The administrator chooses Data Engineer, System Admin or both roles.
3. UIABO creates an internal `login@uiabo.ai` identity and returns a generated temporary password once. This identifier does not create an email inbox or a Firebase Authentication user.
4. The administrator shares the credentials privately. The temporary password expires after 7 days.
5. The staff member signs in and must replace the temporary password before accessing portal functions.
6. Forgotten internal passwords are reset by an administrator from the staff account's details page. There is no verification/reset email for internal logins.

The original verified Firebase administrator/staff logins remain supported, including the existing project administrator. New staff do not self-register. Do not assign privileges based only on a typed email address; the backend checks active System Admin permissions for creation and role changes.

**Find users** shows separate **Staff Accounts** and **App Users** tables, each with its own account-type filter before the result limit. Full names and display names are stored separately for new internal staff. Internal staff logins cannot be converted to app accounts; a real app email remains separate.

## Authentication and data

Internal staff passwords use salted scrypt hashes. Session tokens are random, stored only as hashes on the server, and kept in browser session storage. Server sessions expire after 30 minutes of inactivity or 8 hours in total. Password changes/resets invalidate older sessions; suspension and current roles are checked server-side. Passwords and tokens are not written into audit records. Temporary credentials are returned with `Cache-Control: no-store`.

Firestore client rules must deny direct access to `staff_credentials`, `staff_login_index`, `staff_sessions` and `staff_login_attempts`. This project's rules deny all client database access; the backend uses its authorised service identity. Never expose staff credentials through generic profile APIs or put server secrets in Vite variables.

The server source is in `../backend/app/accounts/staff_auth.py` and `../backend/app/routers/staff_auth.py`. Profiles remain in `users`; credential/session records are separate. `POST /admin/staff` creates staff; `/portal/auth/login`, `/session`, `/password`, `/logout` handle internal sessions. Existing permission and audit endpoints continue to enforce role checks.

## Local development

Start the shared backend on port 8000 using the root setup guide. From this folder:

```powershell
Copy-Item .env.example .env
npm.cmd ci
npm.cmd run dev
```

Set the Firebase public web configuration for legacy administrator sign-in in `.env`. For a local backend, leave `VITE_API_URL` empty and set `VITE_PROXY_TARGET=http://127.0.0.1:8000`. Vite normally serves http://localhost:5174 and proxies API requests to that backend. Alternatively, set the proxy target to the hosted backend. The browser configuration must never contain server API keys or administrator credentials.

## Publish updates

Copy `.env.production.example` to `.env.production` and supply the public Firebase configuration. The production API URL is the hosted HTTPS Cloud Run endpoint.

After Google Cloud CLI login, from this folder run:

```powershell
python scripts/deploy-firebase.py
```

This builds and publishes only the separate `uiabo-portal-69497` Hosting site using an access token held in memory. With Firebase CLI authentication, `firebase deploy --only hosting:staff-portal` uses the same separate target. The public marketing website and APK downloads have their own deployment.

The hosted backend allows the two exact staff origins in `../deploy/cloud-run.env.yaml`. Keep them when redeploying. A new staff-auth backend revision must be live before publishing the corresponding portal UI.
