# Contributing

Thank you for helping. Bug reports, translations, corrections from people who work in clinics and code are all welcome.

## Before you start

- **Found a bug?** Open an issue with the steps to see it in the demo clinic.
- **Want a feature?** Open an issue first and say who needs it and what they do today. It saves you from building something
  that does not fit.
- **Found a security problem?** Do not open an issue. Follow [SECURITY.md](SECURITY.md).
- **Never paste real patient data**, in issues, tests or screenshots. Invent it.

## Run it on your machine

You need Node (the version in `.nvmrc`) and Docker.

```bash
git clone https://github.com/ericrisco/dentalia-crm.git
cd dentalia-crm
npm ci
cp .env.example .env
docker compose up -d postgres mailpit
npm run db:reset      # migrates and seeds the demo clinic. It empties the local database first
npm run dev           # http://localhost:3000
```

Log in as `ana@brisamar.example` with `dentalia-demo-2026`. The other people are in the [README](README.md#demo-clinic).
Emails arrive at <http://localhost:8025>.

If a port is taken, change it in `.env` (`POSTGRES_PORT`, `MAILPIT_PORT`, `SMTP_PORT`) and in the matching URLs.

## Make a change

[AGENTS.md](AGENTS.md) is the guide to the code, for people as much as for AI agents. In short:

1. Write the test first when you fix a bug. It should fail for the reason in the report.
2. Put rules in `src/server/modules`, not in a page or a component.
3. Check the permission and the clinic in every service, and test that the wrong role and the wrong clinic are refused.
4. Add every text to `messages/en.json` and `messages/es-ES.json`.
5. Look at the screen on a desktop and at 390 px, and use it with the keyboard.
6. Run `scripts/verify.sh`. Add `--e2e` if you changed a screen.

Then open a pull request that says what changes for the person who uses it. Keep it to one thing.

Commit messages start with a [gitmoji](https://gitmoji.dev) and a type: `🐛 fix: keep the phone number when the form fails`.

## Change the database

Edit `src/server/db/schema.ts` and run `npm run db:generate`. Read the SQL it writes. Never edit a migration that is already on
`main`. Triggers and exclusion constraints go by hand in the migration file.

## Licence

You agree that your contribution is published under the [MIT licence](LICENSE).
