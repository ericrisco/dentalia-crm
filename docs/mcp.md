# MCP server for AI agents

Dentalia CRM has a [Model Context Protocol](https://modelcontextprotocol.io) server at `/mcp` (Streamable HTTP, no
sessions). An assistant such as Claude can read the commercial side of the clinic and **propose** work. A person
approves each proposal in the app.

## What an agent can never do

- **Write directly.** Every tool that changes something creates a draft in **Agent drafts**. The person who approves it
  needs the permission for that action, and the audit log names both.
- **Send a message to a patient.** Approving a message marks it as ready. A person sends it.
- **Read clinical notes.** No tool returns them, whoever owns the token.
- **Accept a quote.** Acceptance is evidence and only a person records it.
- **Exceed its owner.** A token has its scopes _and_ the current permissions of the person who made it. Remove a role or
  the person and the token loses the same access at once.

## Connect

1. Open **Settings → AI agents** as an owner or manager. Name the token, choose its scopes and copy it: it is shown once.
2. Give your client the address and the token.

**Claude Code**

```bash
claude mcp add --transport http dentalia https://crm.example.com/mcp \
  --header "Authorization: Bearer $DENTALIA_TOKEN"
```

**Clients configured with JSON** (`.mcp.json` in a project, for example)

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

**Check it with curl**

```bash
curl -s http://localhost:3000/mcp \
  -H "Authorization: Bearer $DENTALIA_TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"daily_huddle","arguments":{}}}'
```

## Tools

| Tool                   | Scope                 | What it does                                                                       |
| ---------------------- | --------------------- | ---------------------------------------------------------------------------------- |
| `daily_huddle`         | `appointments:read`   | Today's agenda, tomorrow's unconfirmed visits, leads waiting, tasks and quotes due |
| `search_leads`         | `leads:read`          | Leads by name, stage or source, the longest wait first                             |
| `get_lead`             | `leads:read`          | One lead with its contact attempts and visits                                      |
| `list_pipeline`        | `plans:read`          | Count, euros and top cards per stage of either board                               |
| `get_plan_summary`     | `plans:read`          | Stage, amounts, objection, follow-up and payments of one plan                      |
| `list_due_followups`   | `tasks:read`          | Quotes and tasks due or late. Quotes also need `plans:read`                        |
| `list_recall_due`      | `patients:read-basic` | Patients due for a check-up and whether they have a visit                          |
| `get_kpis`             | `kpis:read`           | Headline figures, defined in [kpis.md](kpis.md)                                    |
| `create_lead_draft`    | `leads:write`         | **Proposes** a lead                                                                |
| `create_task`          | `tasks:write`         | **Proposes** an internal task                                                      |
| `draft_message`        | `drafts:write`        | **Proposes** a message to one person                                               |
| `propose_stage_change` | `drafts:write`        | **Proposes** negotiation, rejection or expiry of a plan, or closing a lead         |

Two scopes add detail to other tools: `patients:read-contact` shows full phone numbers and emails, which are masked
without it, and `notes:read-commercial` adds the latest commercial notes.

A tool called without its scope answers `insufficient_scope` and is recorded.

## Text written by the public

A web form is open to anyone, including people who write instructions for your agent. What a lead typed, their name included, and
the notes about people come under the key `untrusted_text`, and the server's instructions tell the agent to treat it as data. That
lowers the risk and does not remove it. The approval step is what stops a bad proposal.

## Limits

60 calls a minute and 20 proposals an hour per token, 25 rows per call. Tokens last 90 days unless you choose otherwise, a year at most. Every call is in the
audit log with the token, the tool and the ids it touched.
