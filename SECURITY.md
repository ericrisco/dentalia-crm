# Security

## Status

Dentalia CRM is an early release. It has had no external security audit. **Do not put real patient data in it yet.**

## Report a vulnerability

Use [private vulnerability reporting](https://github.com/ericrisco/dentalia-crm/security/advisories/new) on GitHub, not a public
issue. If that page is not available, contact the maintainer through [their profile](https://github.com/ericrisco) without
details and ask for a private channel. Say what an attacker could do and how to reproduce it with the demo clinic. Only the
latest version on `main` receives fixes.

Please test on your own installation, never on someone else's.

## How it protects the clinic

| Risk                                     | What stops it                                                                                                                                                              |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Someone sees another clinic's data       | Every query filters by clinic, and composite foreign keys make a link between clinics impossible                                                                           |
| Staff see more than their work needs     | Permissions by role, checked in the service and not only in the screen. Clinical notes are for clinical roles                                                              |
| Someone changes the past                 | The audit log, consents and acceptances are append-only through triggers and database grants. The audit log is a hash chain that **Access log → Check integrity** verifies |
| A quote changes after the patient saw it | Presented versions are frozen by the database                                                                                                                              |
| Stolen passwords                         | argon2id, limits on attempts by account and address, sessions that can be closed. Session and reset tokens are stored hashed                                               |
| Cross-site attacks                       | Content Security Policy with a nonce, `SameSite` and `HttpOnly` cookies, origin checks on actions and on `/mcp`                                                            |
| A forged lead                            | HMAC signature with a timestamp, and each request accepted once                                                                                                            |
| An AI agent misled by hostile text       | Agents only propose. Public text is labelled as untrusted. Tokens have scopes, expire and never exceed their owner                                                         |
| Spreadsheet formulas in an export        | Cells that start like a formula are escaped                                                                                                                                |

## Before you expose an installation

- Set your own `APP_SECRET` (`openssl rand -base64 32`), `POSTGRES_PASSWORD` and `APP_DB_PASSWORD`. The defaults are public, and the app refuses to
  start on an `https` address with the example secret.
- Set `SEED_DEMO=false`. The demo accounts share a published password.
- Serve it over HTTPS and set `APP_URL` to that address, so that cookies are marked `Secure`.
- Set `TRUST_PROXY=true` behind a proxy that overwrites `X-Forwarded-For`, and only then. Without it the app does not know the
  address of each visitor: the access log has none, and the limit on login attempts by address becomes one limit shared by everyone.
- Keep the app on its restricted database role. Only migrations use the owner role.
- Encrypt the disk and the backups, and practise restoring one.

## Known limits

- No second factor and no single sign-on.
- Changing a password closes sessions but not the agent tokens of that person. Revoke those in **Settings → AI agents**.
- An owner or manager can invite accounts with any role except owner. Each invitation is in the access log.
- Attachments and clinical images are not stored.
- The hash chain shows tampering but someone with full control of the database could rebuild it. Copy the last hash somewhere else
  from time to time.
- The project gives you tools for the GDPR and the Spanish health law. It does not make a clinic compliant by itself.
