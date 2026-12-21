# Working on Dentalia CRM

A CRM for dental clinics. One Next.js app, one PostgreSQL database. People read it in Spanish or English.

## Commands

```bash
scripts/verify.sh          # the gate CI runs: types, lint, format, tests, build
scripts/verify.sh --fast   # types, lint, format, unit tests. No database
scripts/verify.sh --e2e    # everything plus the browser journeys
npm run test:integration -- tests/integration/plans.test.ts    # one file
npm run test:e2e -- quote                                      # one journey
npm run db:reset           # empties the local database, migrates and seeds the demo clinic
npm run format
```

Tests need PostgreSQL. They use `TEST_DATABASE_URL` if it is set, else Docker, else a local `initdb`. Node comes from
`.nvmrc`. Setup is in [CONTRIBUTING.md](CONTRIBUTING.md).

## Where things are

| Path                                           | What                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `src/server/modules/`                          | The domain. One file per area: `leads`, `patients`, `plans`, `agenda`, `tasks`, `cadences`, `recall`, `kpis`… |
| `src/server/permissions.ts`                    | Roles × permissions, and what each API scope needs                                                            |
| `src/server/context.ts`                        | `Ctx`, `authorize`, `write` (a transaction with its audit rows)                                               |
| `src/server/db/schema.ts`, `drizzle/`          | Tables and migrations. `0001_guards.sql` holds triggers and exclusion constraints                             |
| `src/server/mcp/`                              | The MCP server and its tools                                                                                  |
| `src/lib/`                                     | Pure helpers with unit tests: money, time, FDI teeth, contact data                                            |
| `src/app/(app)/`                               | Screens. Each folder has its page and its `actions.ts`                                                        |
| `src/components/ui/`, `src/components/app/`    | Basic controls, and pieces that know the domain                                                               |
| `messages/en.json`, `messages/es-ES.json`      | Every text on screen. Same keys in both                                                                       |
| `src/server/db/seed/`                          | The demo clinic, built by calling the real services day by day                                                |
| `tests/unit`, `tests/integration`, `tests/e2e` | Vitest, Vitest on real PostgreSQL, Playwright                                                                 |
| `docs/`                                        | Architecture, KPI formulas, webhooks, MCP                                                                     |

## How a change goes

1. **A service** in `src/server/modules`: `authorize(ctx, "…")`, parse the input with Zod, then `write(ctx, async (w) => …)` with
   `w.audit()` and, if the patient's history should show it, `w.activity()`.
2. **An action** in the screen's `actions.ts`: `act(...)` around the service. It turns errors into form messages.
3. **The screen**: a server component calls `requirePage("permission")` and reads through services. Forms use `ActionForm`.
4. **Texts** in both message files, in the words of a clinic.
5. **Tests**: the behaviour, a role that may not, and another clinic.

## Rules that are easy to break

- Filter every query by `ctx.clinic.id`. Relations between tables carry the clinic id too.
- Money is integer cents (`src/lib/money.ts`). Never compute an amount in the browser and trust it.
- A calendar day is a `YYYY-MM-DD` string in the clinic's time zone (`src/lib/time.ts`). Take the current time from
  `ctx.now()`, never from `new Date()`.
- A quote version is frozen once presented. The database refuses changes, and so do the audit log, consents and acceptances.
- Clinical notes never leave the clinical screens: not in lists, exports for staff, logs or MCP.
- Errors a person can cause are `throw new AppError("code")`, with the text under `errors` in both message files.
- In a Drizzle `select` from one table, columns inside ` sql` `` lose their table name. Name it in subqueries: `${t.patients}.id`.
- Never edit an applied migration. Change `schema.ts` and run `npm run db:generate`.
- This Next.js version differs from what you may remember. Its docs are in `node_modules/next/dist/docs/`.
- Only invented data, in code, tests, screenshots and issues.

Commits are small and start with a gitmoji: `✨ feat: …`, `🐛 fix: …`, `📝 docs: …`.
