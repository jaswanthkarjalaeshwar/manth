# Operations

Operator view: `/ops` (local, loopback only). Every value is computed from stored runs and events by `src/ops/metrics.ts`. Nothing is sent off the machine; ideas are shown only to the local user.

| Metric | Formula | Source |
|---|---|---|
| Time | last event time minus first event time, finished runs only | run_events.at |
| First verified | time of the first `source_read` event whose evidence is host-verified, minus run start | run_events, evidence.verified |
| Parts | recommendations stored for the run | recommendations |
| Via contributor | recommendations with discoveredVia = graph | recommendations |
| Saved / rejected | builder decisions | recommendations.decision |
| GitHub | requests counted by the client, including failed ones | runs.usage.githubRequests |
| Model calls | calls counted by the broker | runs.usage.modelCalls |
| Tokens | provider-reported total tokens; "–" when the provider reports none. Estimated tokens are stored separately and never shown as actual | runs.usage.reportedModelTokens |
| Rejected tool calls | `tool_rejected` events (invalid args, unknown tools, out-of-run identifiers, provider errors) | run_events |
| Public graph cache | rows in repositories, developers, edges | graph tables |

Not instrumented: exports (downloads are not logged), cost in currency (provider prices vary and are not assumed).

## Quotas

Checked before a run is created (UI API and /api/v1): at most `MANTH_MAX_QUEUED` (default 3) queued or running, and `MANTH_MAX_RUNS_PER_HOUR` (default 30). A repeated idempotency key is never refused. Per-run caps on GitHub requests, model calls and seconds are enforced by the broker.

## Deletion and retention

Deleting a run (`/ops`, or `DELETE /api/runs/{id}`) removes its idea, requirements, events, evidence and decisions in one transaction. Public GitHub facts (repositories, developers, edges) are shared cache and stay. `MANTH_RETENTION_DAYS=N` deletes finished runs older than N days when the server starts.

## Accounts and tenant isolation: not built

The product runs for one person on loopback. Multi-user beta needs a decision on identity (provider, hosting) before any code: then every project, run, evidence and export query gets an owner check, the API and MCP need scoped tokens, and cross-tenant negative tests become release gates. Until then public deployment is blocked. The recorded demo is the one exception, see THREAT-MODEL.md.
