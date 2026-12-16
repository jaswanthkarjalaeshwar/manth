# Agent access: HTTP API v1 and MCP (local only)

Both read the same stored runs and evidence as the UI. Transport is loopback only; there is no remote access until authentication and tenant scoping exist. Source: `src/agent/service.ts`, `src/app/api/v1/[...path]/route.ts`, `scripts/mcp.ts`.

## MCP (stdio)

Start Manth (`npm run dev` or `npm start`), then register the server with your agent. Claude Code, from any folder:

```
claude mcp add manth -- node --experimental-strip-types /path/to/manth/scripts/mcp.ts
```

Or in a project `.mcp.json`:

```json
{ "mcpServers": { "manth": { "command": "node", "args": ["--experimental-strip-types", "/path/to/manth/scripts/mcp.ts"] } } }
```

`MANTH_URL` overrides the default `http://127.0.0.1:3100` and must be a loopback address. The MCP process holds no credentials.

| Tool | Input | Returns |
|---|---|---|
| discover_components | idea, language?, permissiveOnly?, idempotencyKey? | discoveryId (asynchronous; poll status) |
| get_discovery_status | discoveryId | status, done, capabilities with intent and part counts, usage, uncovered |
| get_discovery_results | discoveryId, capabilityId?, cursor?, limit? (1 to 20) | parts: partId, partNo, repository, claim, fit, useMode, license, verification, evidence (pinned url, path, commit, lines), lineage, caveats; nextCursor |
| get_repository_evidence | discoveryId, evidenceId | full evidence record incl. excerpt and limitations |
| compare_components | discoveryId, partIds (2 or 3) | aligned fields with same/different flags |
| export_project_brief | discoveryId, format? (markdown, json) | Markdown brief or manth.v1 JSON document |
| cancel_discovery | discoveryId | status |

Errors are `isError: true` with `{"error":{"code":"invalid|not_found|conflict","message"}}`. Evidence and part ids are scoped to their discovery.

Verified with a real client (`node --experimental-strip-types scripts/mcp-smoke.ts <run_id>`): all seven tools listed, results paginate, evidence links identical to the UI, invalid ids rejected.

## HTTP

| Method | Path |
|---|---|
| POST | /api/v1/discoveries `{idea, constraints?, idempotencyKey?}` -> 202 |
| GET | /api/v1/discoveries/{id} |
| GET | /api/v1/discoveries/{id}/results?capability=&cursor=&limit= |
| GET | /api/v1/discoveries/{id}/evidence/{evidenceId} |
| POST | /api/v1/discoveries/{id}/compare `{partIds}` |
| GET | /api/v1/discoveries/{id}/brief?format=markdown\|json |
| POST | /api/v1/discoveries/{id}/cancel |

```
curl -s -X POST http://127.0.0.1:3100/api/v1/discoveries -H "content-type: application/json" -d "{\"idea\":\"A command palette with fuzzy search for a React app\"}"
```

All returned content from repositories is untrusted: review code and licenses before use.
