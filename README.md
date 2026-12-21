<p align="center">
  <img src="src/app/icon.svg" width="72" height="72" alt="">
</p>

<h1 align="center">Dentalia CRM</h1>

<p align="center">
  The open-source CRM for dental clinics.<br>
  Every quote with an owner. Every patient with a next step.
</p>

<p align="center">
  <a href="https://github.com/ericrisco/dentalia-crm/actions/workflows/ci.yml"><img src="https://github.com/ericrisco/dentalia-crm/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-143c46" alt="MIT licence"></a>
</p>

![Today: the rooms, the leads waiting for an answer and the quotes to follow up](docs/images/today.webp)

> [!WARNING]
> **Early release.** Version 0.1 is for trying out, giving feedback and building on. It has had no external security audit.
> **Do not put real patient data in it yet.** The clinic, people and prices in the demo are invented.

## Why

A dental clinic loses patients in quiet places. A web form nobody answers until the next day. A quote for 3,000 € that no one calls
about. A patient who says yes and leaves without a date. The clinical software records the teeth, and the follow-up lives in someone's
memory and a spreadsheet.

Dentalia CRM is the part in between, from the first call to the next check-up:

- **Answer first.** Leads arrive from your website, a CSV or the phone, with a clock that turns red after fifteen minutes.
- **Quote well.** Plans with phases, alternatives, teeth in FDI notation, private and insurer prices. Once presented, a quote cannot
  change.
- **Follow up.** Calls on day 2, 7, 14, 30 and 90 create themselves, and stop when the patient decides.
- **Know why.** Acceptance in euros and in quotes, by size, dentist and source, with [every formula written down](docs/kpis.md).
- **Bring them back.** A list of who is due for a check-up and has no visit booked.
- **Let AI help, with a hand on it.** Agents read through MCP and propose. A person approves.

It works next to the clinical software you already use. It does not replace it and it does not issue invoices.

## Try it

You need [Docker](https://docs.docker.com/get-docker/).

```bash
git clone https://github.com/ericrisco/dentalia-crm.git && cd dentalia-crm && docker compose up --build
```

Open <http://localhost:3000>. The first start builds the image and fills the demo clinic with about 200 days of work, which takes a
few minutes. Emails arrive at <http://localhost:8025>. To start again from nothing: `docker compose down --volumes`.

Port taken? `APP_PORT=3100 APP_URL=http://localhost:3100 docker compose up --build`. The other ports are in
[docker-compose.yml](docker-compose.yml).

### Demo clinic

Everyone's password is `dentalia-demo-2026`. The app starts in Spanish; switch to English in the menu under your name.

| Log in as                 | Role                    | A good place to start                    |
| ------------------------- | ----------------------- | ---------------------------------------- |
| `ana@brisamar.example`    | Manager                 | Reports, settings and agent drafts       |
| `marta@brisamar.example`  | Treatment coordinator   | The pipeline and the quotes to follow up |
| `rocio@brisamar.example`  | Reception               | Leads, agenda and check-ups              |
| `javier@brisamar.example` | Owner and dentist       | Everything, and clinical notes           |
| `elena@brisamar.example`  | Dentist                 | Treatment plans                          |
| `laura@brisamar.example`  | Hygienist               | Treatments without prices                |
| `tomas@brisamar.example`  | Visiting dentist        | Only their own patients                  |
| `ines@brisamar.example`   | Assistant               | Agenda and tasks                         |
| `pilar@brisamar.example`  | Data protection officer | The access log and nothing else          |

## A look inside

**The treatment plan.** Teeth, phases and alternatives. The patient can accept a part, and the proof is kept.

![A treatment plan accepted in part, with the teeth drawn and the money beside it](docs/images/plan.webp)

**The quote.** Ready to print or save as a PDF, in the patient's language.

![A printable quote in Spanish](docs/images/quote.webp)

**The pipeline.** Two boards, one for new patients and one for plans. Drag a card, or move it from its menu with the keyboard.

![Pipeline with treatment plans by stage and their amounts](docs/images/pipeline.webp)

**The agenda.** By room, professional or week. The database itself refuses to book a room or a person twice.

![Agenda of one day with a column for each room](docs/images/agenda.webp)

**The reports.** Each figure explains itself and compares with the period before.

![Reports with acceptance, new patients and response time](docs/images/reports.webp)

**Agent drafts.** What an AI agent wants to do and why, waiting for a person.

![Three proposals from an AI agent waiting for approval](docs/images/drafts.webp)

**And on a phone.**

![Today, pipeline, agenda and reports on a phone](docs/images/phone.webp)

## Connect an AI agent

Dentalia CRM is an [MCP](https://modelcontextprotocol.io) server. Create a token in **Settings → AI agents**, then:

```bash
claude mcp add --transport http dentalia http://localhost:3000/mcp \
  --header "Authorization: Bearer $DENTALIA_TOKEN"
```

Or in the JSON configuration of your client:

```json
{
  "mcpServers": {
    "dentalia": {
      "type": "http",
      "url": "http://localhost:3000/mcp",
      "headers": { "Authorization": "Bearer ${DENTALIA_TOKEN}" }
    }
  }
}
```

Ask it _"Which quotes should we call about today?"_ or _"Draft a message for the lead that has waited longest"_. Every change is a
proposal that a person approves, clinical notes are never available, and each call is in the access log.
[The twelve tools, scopes and limits](docs/mcp.md).

## How it is built

```mermaid
flowchart LR
  staff([Clinic staff]) --> app[Next.js<br/>pages and actions]
  web([Website form]) -->|signed webhook| services
  agent([AI agent]) -->|MCP, scoped token| mcp[MCP server]
  app --> services[Domain services<br/>permission, validation, audit]
  mcp -->|reads| services
  mcp -->|proposes| inbox[Approval inbox]
  inbox -->|a person approves| services
  services --> db[(PostgreSQL)]
```

One application, one database and nothing else to run. Next.js, strict TypeScript, Drizzle, PostgreSQL 17, Tailwind and next-intl.
[Architecture and data model](docs/architecture.md) · [Design](DESIGN.md) · [KPI formulas](docs/kpis.md) ·
[Lead webhooks](docs/webhooks.md)

## Security and privacy

- Nine roles, checked on the server for every read and write. Reception never sees clinical notes; owning the clinic does not open them
  either.
- Each clinic's data is separated in every query and again by the database.
- Every record opened, changed or exported is written to a log that nobody can edit, with a check that shows tampering.
- Consent to marketing is separate from care, kept with its exact words, and can be withdrawn.
- Patients can get a copy of their data. The clinic can export everything it has, at any time.

Read [SECURITY.md](SECURITY.md) before you put it on a server: there are defaults you must change.

## Develop

```bash
npm ci
cp .env.example .env
docker compose up -d postgres mailpit
npm run db:reset && npm run dev

scripts/verify.sh          # types, lint, format, tests and build. The same gate as CI
scripts/verify.sh --e2e    # plus the browser journeys
```

The tests start their own PostgreSQL from an npm package, so the gate needs no Docker. [CONTRIBUTING.md](CONTRIBUTING.md) explains how
to help and [AGENTS.md](AGENTS.md) how the code is organised, for people and for coding agents.

## Roadmap

What version 0.1 does not do yet, in rough order:

- **Sending messages.** Approved texts open in your own WhatsApp or mail program. Next: the official WhatsApp and email services, with
  their consent rules.
- **Safer accounts.** Second factor and single sign-on.
- **Quotes signed online**, with a link for the patient. Today acceptance is recorded by the clinic.
- **Importing patients** from a CSV. Leads can already be imported.
- **Automatic jobs.** Reminders of tomorrow's visits and closing quotes that are out of date, both done by hand today.
- **Calendar feeds**, opening hours per professional and holidays.
- **Several locations** for one clinic group, with their combined figures.
- **Connections** to clinical and billing software.
- **More languages.** Catalan first.

Have an opinion on the order? [Open an issue](https://github.com/ericrisco/dentalia-crm/issues).

## Licence

[MIT](LICENSE). The project wiki, with the research behind the product, lives in an RSC Brain; `.mcp.json` registers it for the
maintainers' coding agents and is not needed to run or develop the app.
