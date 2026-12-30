# Certificates

There are four kinds. Each proves something different, and none replaces another.

| What it protects | Who issues it | Without it |
|---|---|---|
| Windows installer | A code signing service | Windows shows "Unknown publisher" and may block the installer |
| macOS app | Apple | macOS refuses to open the app normally |
| Server address (https) | Let's Encrypt, automatically through Caddy | The app refuses to connect |
| Database connection | Your database host | The server refuses to start |

Prices and eligibility below are from memory. Check them with the issuer before you buy.

## macOS

1. Join the Apple Developer Program as an organization (about $99 a year). Apple asks for a D-U-N-S number, which can take days, so start here.
2. In your account, create a **Developer ID Application** certificate. Export it from Keychain Access as a `.p12` file with a password.
3. In App Store Connect, under Users and Access, Integrations, create a team API key with the Developer role. Download the `.p8` file. You can only do that once.

| GitHub setting | Kind | Value |
|---|---|---|
| `APPLE_CERTIFICATE` | secret | The `.p12` file as text: `base64 -i cert.p12` |
| `APPLE_CERTIFICATE_PASSWORD` | secret | Its password |
| `APPLE_API_KEY_CONTENT` | secret | The contents of the `.p8` file |
| `APPLE_SIGNING_IDENTITY` | variable | `Developer ID Application: Your Company (TEAMID)` |
| `APPLE_API_ISSUER` | variable | Issuer ID shown above the key list |
| `APPLE_API_KEY_ID` | variable | Key ID |

## Windows

New code signing keys have to live in certified hardware, so a plain `.pfx` file is no longer sold. A cloud signing service is the simplest route. The pipeline is set up for Microsoft's (Azure Trusted Signing, also called Artifact Signing), at about $10 a month.

1. Create an Azure subscription and a signing account. Complete identity validation for your company. Availability depends on country and company age, so check that first.
2. Create a **Public Trust** certificate profile.
3. Register an application in Entra ID and give it the certificate profile signer role.

| GitHub setting | Kind | Value |
|---|---|---|
| `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` | secrets | From the registered application |
| `AZURE_SIGNING_ENDPOINT` | variable | For example `https://eus.codesigning.azure.net` |
| `AZURE_SIGNING_ACCOUNT` | variable | Signing account name |
| `AZURE_SIGNING_PROFILE` | variable | Certificate profile name |

If you aren't eligible, buy an OV or EV certificate with cloud signing from an authority such as DigiCert, Sectigo or SSL.com, and replace the `signCommand` in `.github/workflows/release.yml` with theirs. SmartScreen can still warn about a newly signed app until enough people have installed it.

## Linux

Linux doesn't use paid certificates. The pipeline signs the list of checksums with your own GPG key. Set `LINUX_GPG_KEY` (output of `gpg --armor --export-secret-keys KEYID`) and `LINUX_GPG_PASSPHRASE`, and publish the public key on your website.

## Turn it on

1. In GitHub, open Settings, Environments, and create one called `release`. Add yourself as a required reviewer, so nobody can use your certificates without your approval.
2. Add the secrets and variables above to that environment, one platform at a time if you like.
3. Before the first public release, settle the product name, the `identifier` and the copyright line in `desktop/src-tauri/tauri.conf.json`. Changing the identifier later makes the system treat it as a different app.
4. Push a tag: `git tag v0.1.0 && git push --tags`.

Files marked `UNSIGNED` are for testing. The signed builds are checked automatically, and the run stops if a signature isn't valid.

## Keep them safe

- Never commit a `.p12`, `.p8` or key. `.gitignore` already excludes them.
- Put expiry dates in a shared calendar. Signed Windows files are timestamped, so they keep working after the certificate expires.
- If a key leaks, revoke it with the issuer first, then replace it.
