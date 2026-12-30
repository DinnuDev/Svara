# Svara

Video dubbing workstation: a desktop app, and an optional server for team sign-in and sharing.

| Folder | What it is |
|---|---|
| `ui/` | The interface. One source builds both the browser prototype and the desktop app. |
| `desktop/` | The installable app (Tauri 2, Rust) |
| `server/` | Sign-in, organizations and sharing (Rust, PostgreSQL) |
| `deploy/` | Docker setup with automatic https |
| `docs/` | [Server setup](docs/server-setup.md), [certificates](docs/certificates.md) |

## Status

Real: sign-in, organizations, groups, project sharing, sync, version history, installers.
Simulated: speech recognition, translation, voices, model and language downloads, and video export.

## Run it

```sh
cd desktop && npm install && npm run ui && npm run dev
```

The app works without a server. To try team features on your own computer, with a pretend sign-in provider and an empty database on a throwaway PostgreSQL (this resets the password of its `svara_app` user):

```sh
cd server && cargo build
DATABASE_ADMIN_URL=postgres://postgres:PASSWORD@localhost/svara_demo node tests/e2e.mjs --demo
# choose who signs in next:
curl "http://127.0.0.1:9101/person?sub=u1&email=ana@acme.test&name=Ana"
```

Then sign in with server `http://127.0.0.1:8099` and organization `acme`.

## Test it

```sh
cd server && cargo test && DATABASE_ADMIN_URL=<empty database> node tests/e2e.mjs
cd desktop/src-tauri && cargo test
```

## How organizations are kept apart

1. Every table has row-level security. The server's database user can't bypass it, and the server refuses to start with one that can.
2. Every request runs in a transaction locked to the caller's organization.
3. Links between tables include the organization, so rows from two organizations can't be connected.

## Not built yet

- Two people editing at the same moment: the second save asks which version to keep. There is no live co-editing.
- Video and audio files aren't uploaded. Teammates need their own copy of the media.
- No request rate limiting. Add it at your proxy or firewall before opening the server to the internet.
- No automatic account removal (SCIM), automatic app updates, or self-service organization sign-up.
- Projects are still kept in the app's own web storage on each computer, which holds roughly 5 MB. Moving them to files comes next.
