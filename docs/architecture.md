# Architecture

One Next.js application and one PostgreSQL database. There is no queue, cache or second service to run.

```mermaid
flowchart LR
  staff([Clinic staff]) -->|browser| pages[Pages and actions<br/>src/app]
  web([Website form]) -->|signed POST| hook[Lead webhook<br/>src/app/api]
  agent([AI agent]) -->|token| mcp[MCP server<br/>src/server/mcp]
  pages --> services
  hook --> services
  mcp -->|reads| services
  mcp -->|proposes| drafts[Approval inbox]
  drafts -->|a person approves| services
  services[Domain services<br/>src/server/modules<br/>permission, validation, transaction] --> db[(PostgreSQL<br/>triggers, constraints,<br/>restricted role)]
  services --> mail[SMTP: invitations and passwords]
```

## A request, step by step

1. `src/proxy.ts` adds the security headers and a new Content Security Policy nonce.
2. The page or action reads the session and builds a `Ctx`: the clinic, the person with their permissions, the time and the database.
3. It calls a service in `src/server/modules`. The service checks the permission, validates the input and filters by clinic.
4. Changes go through `write(ctx, …)`: one transaction with the change, its audit rows and the entries in the person's history.
5. A rule broken by the user is an `AppError`. The form shows it next to the field in the user's language.

MCP tools and webhooks build the same `Ctx` in their own way and call the same services, so a rule written once applies to all.

## Decisions worth knowing

- **The database defends the rules that matter most.** Double booking is an exclusion constraint. Presented quotes, the audit log,
  consents and acceptances are protected by triggers. Foreign keys include the clinic, so a row cannot point to another clinic. The
  application connects with a role that has no right to alter the evidence tables.
- **The audit log is a chain.** Each row carries the hash of the one before. A check walks the chain and names the first row that does
  not match.
- **The plan is the centre.** A plan has versions, a version has alternatives, an alternative has phases with lines. A line copies the
  name and price from the catalogue, so later price changes do not touch old quotes.
- **Days are not instants.** "Due on Tuesday" is a date in the clinic's calendar. "At 10:00" is an instant computed from the clinic's
  time zone. The two never mix.
- **Agents propose.** A write from an agent is stored as a draft and runs with the permissions of the person who approves it.
- **The demo is a simulation.** The seed lives through about 200 days by calling the real services, so figures, history and audit agree.

## Data model

```mermaid
erDiagram
  CLINIC ||--o{ USER : employs
  CLINIC ||--o{ LEAD : receives
  LEAD |o--o| PATIENT : "becomes"
  PATIENT ||--o{ TREATMENT_PLAN : has
  TREATMENT_PLAN ||--|{ PLAN_VERSION : "is quoted in"
  PLAN_VERSION ||--|{ ALTERNATIVE : offers
  ALTERNATIVE ||--|{ PHASE : "is split in"
  PHASE ||--o{ LINE : contains
  PROCEDURE ||--o{ LINE : "is copied to"
  TREATMENT_PLAN ||--o{ ACCEPTANCE : "is proved by"
  TREATMENT_PLAN ||--o{ PAYMENT : collects
  PATIENT ||--o{ APPOINTMENT : attends
  LEAD ||--o{ APPOINTMENT : attends
  PATIENT ||--o{ RECALL_SCHEDULE : "is called back by"
  PATIENT ||--o{ CONSENT : gives
  CLINIC ||--o{ TASK : follows
  CLINIC ||--o{ AUDIT_ROW : records
```

Tasks and history entries can belong to a lead, a patient, a plan or a visit. The full definition is in
[`src/server/db/schema.ts`](../src/server/db/schema.ts).

## Tests

- `tests/unit`: pure rules. Milliseconds.
- `tests/integration`: services against a real PostgreSQL that comes from npm. Each file gets a copy of a migrated template database.
- `tests/e2e`: the main journeys in a browser against the production build and the demo clinic, with an accessibility scan of the
  screens at desktop and phone width.
