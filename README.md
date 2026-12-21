# Dentalia CRM

An open-source (MIT) CRM for dental clinics: leads and their sources, patients, treatment plans and quotes
(_presupuestos_), a pipeline to the close, agenda, follow-ups and recall, KPIs, an audit log, and an MCP server
so AI agents can help under human approval. Spain first, with the UI in English and Spanish.

**Status:** research and product definition (phase 1). No application code yet.

## Where the knowledge lives

The project wiki (`02-DOCS/wiki/`) lives in an RSC Brain, synced by the [rsc harness](https://github.com/ericrisco/rsc-harness) v5:
domain research (glossary, clinic operations, treatments and pricing, funnel and KPIs, money and insurers,
legal and data, competitors, AI opportunities) and the feature proposal (`product/feature-proposal.md`).
With access to that Brain, run `rsc brain connect` once to get a working copy of the wiki.

## Agents (MCP)

`.mcp.json` registers the Brain's MCP server for Claude Code. It reads the key from the
`DENTALIA_BRAIN_TOKEN` environment variable; no secret is stored in the repository.

## Data

This is health software in a public repository: only fictional data is allowed here, in code, tests, fixtures
and docs.

## License

MIT, see [LICENSE](LICENSE).
