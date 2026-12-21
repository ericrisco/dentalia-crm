# Accepted harness plan

Plan id: `68ec2c7befea7383fb01cdf1e852d8e4adde52046f239841dcac11cd296ff276`

| Kind | Component | Decision | Reason | Reevaluate when |
| --- | --- | --- | --- | --- |
| agent | developer | selected | The accepted substantial software workflow requires this implementation or review role. | — |
| agent | finding-verifier | selected | The accepted substantial software workflow requires this implementation or review role. | — |
| agent | refuter-correctness | selected | The accepted substantial software workflow requires this implementation or review role. | — |
| agent | refuter-security | selected | The accepted substantial software workflow requires this implementation or review role. | — |
| agent | refuter-tests | selected | The accepted substantial software workflow requires this implementation or review role. | — |
| capability | memory | selected | Local bounded project memory supports continuity without an external account. | — |
| guard | gitmoji-guard | selected | Claude Code supports the commit guard and the accepted code policy includes it. | — |
| hook | code-hooks | selected | The accepted software workflow needs its deterministic code gates. | — |
| integration | context7 | excluded | External MCP connections require a separate, provider-specific consent flow and are outside this local harness plan. | — |
| route | harness-documents | selected | The accepted profile and plan are persisted under 02-DOCS/wiki/harness/. | — |
| skill | analyze | selected | ASDD chain, used for features at complex scope. Cross-checks spec, plan and tasks before any code. | — |
| skill | asdd | selected | ASDD chain, used for features at complex scope. The full feature lane: spec, plan, tasks, build, review, ship. | — |
| skill | automation-strategy | selected | Decides whether a repeated process is worth automating. | — |
| skill | clarify | selected | ASDD chain, used for features at complex scope. Asks the few questions that change what a spec builds. | — |
| skill | connect-tool | selected | Connects an outside tool (an API, a database, a SaaS) when you name one. | — |
| skill | constitution | selected | ASDD chain, used for features at complex scope. Writes the project's non-negotiable rules that ASDD specs are checked against. | — |
| skill | debug | selected | Something broken or a failing test: reproduce the cause first, then fix it. | — |
| skill | decision-challenge | selected | Challenges a risky plan or migration before you commit to it. | — |
| skill | deprecation | selected | Retires an API or feature without breaking whoever uses it. | — |
| skill | design | selected | In every harness; no UI files found here, so it stays idle (only its description is loaded). How web pages and app screens look. | — |
| skill | fable-operator | selected | Careful, checked reasoning for analysis, diagnosis or advice you will act on. | — |
| skill | ftd | selected | The everyday lane: one short feature document per change in 02-DOCS/wiki/ftd/. | — |
| skill | harness | selected | Keeps 01-TOOLS/ and 02-DOCS/ in order when you file or document something. | — |
| skill | idea-refinement | selected | Pressure-tests a rough idea before it becomes a spec. | — |
| skill | implement | selected | ASDD chain, used for features at complex scope. Builds the tasks test-first, with review scaled by `rsc risk`. | — |
| skill | init | selected | Re-runs this setup conversation if you want to change your answers. | — |
| skill | orient | selected | How the assistant talks to you: short answers, analogies if you asked for them. | — |
| skill | parallel | selected | Splits independent tasks across subagents when you ask for several at once. | — |
| skill | plan | selected | ASDD chain, used for features at complex scope. Turns an approved spec into a technical plan. | — |
| skill | review | selected | ASDD chain, used for features at complex scope. Adversarial review of a diff against its spec. | — |
| skill | sdd-init | selected | ASDD chain, used for features at complex scope. Calibrates the ASDD chain to this repo: test and build commands. | — |
| skill | security-audit | selected | Answers «is this secure?»: code, secrets, dependencies, platforms. | — |
| skill | ship | selected | ASDD chain, used for features at complex scope. Lands a verified branch: checks, explainer, merge. | — |
| skill | simplify-code | selected | Makes working code easier to read without changing what it does. | — |
| skill | source-grounded-development | selected | Checks library and framework APIs against their current docs before using them. | — |
| skill | specify | selected | ASDD chain, used for features at complex scope. Turns a fuzzy feature into an approved what/why spec. | — |
| skill | suggest | selected | Notices when a request needs a skill that is not installed, and offers it. | — |
| skill | tasks | selected | ASDD chain, used for features at complex scope. Slices a plan into ordered, checkable tasks. | — |
| skill | tidy | selected | Leaves every repo on its default branch, pushed and pulled, when you ask. | — |
| skill | unslop | selected | Rewrites text other people will read (README, PR text, messages) so it sounds human. | — |
| skill | ux | selected | In every harness; no UI files found here, so it stays idle (only its description is loaded). Whether people can use a screen or flow: every state, forms, navigation. | — |
| skill | verify | selected | ASDD chain, used for features at complex scope. The evidence gate before calling work done: tests, build, criteria. | — |
| skill | worktrees | selected | Gives a task its own git worktree when another session uses this folder. | — |
