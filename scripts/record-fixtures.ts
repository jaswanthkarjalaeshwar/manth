// Records a real public GitHub investigation for deterministic fixture replay.
// Uses GITHUB_TOKEN from .env.local when present (public read-only), else unauthenticated (60 requests/hour).
// Responses are stored without headers, so no credential ever reaches the fixture file.
import { mkdirSync, writeFileSync } from "node:fs";
import { openDb } from "../src/core/db.ts";
import { liveTransport, recordingTransport, type TransportResponse } from "../src/github/client.ts";
import { createRun, getRunView, processNext, FIXTURE_FILE, FIXTURE_META } from "../src/discovery/runner.ts";
import { loadConfig } from "../src/core/config.ts";

export const EXAMPLE_IDEA =
  "A local-first memory layer for coding agents that stores facts in SQLite and lets the agent recall them through an MCP server.";

const sink = new Map<string, TransportResponse>();
const tok = process.env.GITHUB_TOKEN?.trim();
const transport = recordingTransport(liveTransport(tok && tok !== "anonymous" ? tok : null), sink);
const db = await openDb("memory");
const cfg = { ...loadConfig({ MANTH_MODE: "fixture" }), budget: { githubRequests: 58, modelCalls: 0, seconds: 300 } };
// Run as a fixture-mode run so replay matches exactly; transport is live for this recording only.
const { id } = await createRun(db, { idea: EXAMPLE_IDEA }, cfg);
await processNext(db, { transport, cfg });
const v = (await getRunView(db, id))!;
mkdirSync("fixtures/recorded", { recursive: true });
if (v.run.status !== "completed") {
  // Never replace a complete fixture with a partial one.
  writeFileSync("fixtures/recorded/last-partial.json", JSON.stringify(Object.fromEntries(sink)));
  console.log(`NOT SAVED as fixture: run ${v.run.status} (${v.run.error}). Raw responses in fixtures/recorded/last-partial.json`);
  process.exit(1);
}
writeFileSync(FIXTURE_FILE, JSON.stringify(Object.fromEntries(sink), null, 0));
writeFileSync(
  FIXTURE_META,
  JSON.stringify(
    { recordedAt: new Date().toISOString(), source: `api.github.com, ${tok && tok !== "anonymous" ? "fine-grained public read-only token" : "unauthenticated"}, read-only`, idea: EXAMPLE_IDEA, requests: sink.size, status: v.run.status, error: v.run.error },
    null,
    2,
  ),
);
console.log(`status=${v.run.status} requests=${sink.size} recs=${v.recommendations.length} error=${v.run.error ?? "none"}`);
for (const e of v.events) console.log(String(e.seq).padStart(3), e.kind.padEnd(18), e.summary);
for (const r of v.recommendations) console.log(`#${r.rank} ${r.repoFullName} [${r.discoveredVia}] ${r.lineage.map((s) => s.label).join(" -> ")}`);
await db.close();
