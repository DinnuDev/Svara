# Set up the server

You need PostgreSQL 15 or newer, a machine with Docker, and a domain name pointing at that machine.

## 1. Prepare the database

Create an empty database called `svara`. Then, from `deploy/`, with `.env` filled in:

```sh
docker compose build
docker compose run --rm \
  -e DATABASE_ADMIN_URL='postgres://ADMIN:PASSWORD@db.example.com:5432/svara?sslmode=verify-full' \
  -e SVARA_APP_DB_PASSWORD='the password in DATABASE_URL' \
  server migrate
```

This creates the tables and the restricted `svara_app` user. The administrator address is only used for this command and the next one, so don't put it in `.env`. Run the same command after each upgrade.

## 2. Start it

```sh
docker compose up -d
curl https://svara.example.com/healthz     # answers: ok
```

Caddy requests the https certificate on first start. Ports 80 and 443 must be reachable.

## 3. Add an organization

At the organization's sign-in provider (Entra ID, Google Workspace, Okta, Keycloak, Auth0 and so on), register a **web application** with this redirect address:

```
https://svara.example.com/auth/callback
```

Allow the scopes `openid`, `email` and `profile`. Then:

```sh
docker compose run --rm \
  -e DATABASE_ADMIN_URL='...' -e SVARA_CLIENT_SECRET='from the provider' \
  server org-create --slug acme --name "Acme Studios" \
  --issuer https://login.example.com/ --client-id abc123 \
  --domains acme.com --owner ana@acme.com
```

| Provider | Issuer address |
|---|---|
| Microsoft Entra ID | `https://login.microsoftonline.com/YOUR-TENANT-ID/v2.0` (not `common`). Add the optional `email` claim to the ID token. |
| Google Workspace | `https://accounts.google.com`. Only accounts in the listed Workspace domains are accepted. |
| Okta | `https://YOUR-COMPANY.okta.com` |
| Others | The address that serves `/.well-known/openid-configuration` |

Use the issuer exactly as the provider publishes it, including any final slash.

## 4. Sign in

In the app, choose **Sign in**, then enter the server address and the organization's short name (`acme`). The person named with `--owner` becomes the owner on first sign-in. After that, owners change sign-in settings on the Team page.

## Who can do what

| Role | Can do |
|---|---|
| Organization owner | Everything an admin can, plus sign-in settings and choosing owners |
| Organization admin | Members, groups, activity log. Can't open projects that aren't shared with them. |
| Member | Create and share their own projects |
| Project owner | Share, remove and edit |
| Project editor / viewer | Edit / view |

## Look after it

- **Back up** the database and `SVARA_SECRET_KEY`, in different places.
- **When someone leaves,** turn off their account on the Team page. That signs them out at once. Removing them only at the sign-in provider stops new sign-ins, but an open session lasts until it expires (7 days by default).
- **Deleted projects** are hidden, not erased. Erasing them is a manual database job for now.
