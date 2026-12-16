// Builds fixtures/recorded/demo.json: the recorded fixture run, replayed in memory, reduced to what the
// entry page's replay shows. Real recorded data only; no network.
import { writeFileSync } from "node:fs";
import { openDb } from "../src/core/db.ts";
import { loadConfig } from "../src/core/config.ts";
import { createRun, getRunView, processNext, loadFixture, FIXTURE_FILE } from "../src/discovery/runner.ts";
import { fixtureTransport } from "../src/github/client.ts";
import meta from "../fixtures/recorded/meta.json" with { type: "json" };

const db = await openDb("memory");
const cfg = loadConfig({ MANTH_MODE: "fixture" });
const { id } = await createRun(db, { idea: meta.idea }, cfg);
await processNext(db, { transport: fixtureTransport(loadFixture()), cfg });
const v = (await getRunView(db, id))!;
const active = v.requirements.filter((r) => r.status === "active");
const demo = {
  recordedAt: meta.recordedAt,
  idea: v.run.idea,
  status: v.run.status,
  requests: v.run.usage.githubRequests,
  sections: active.map((r, i) => ({ letter: String.fromCharCode(65 + i), capability: r.capability })),
  events: v.events.map((e) => ({ kind: e.kind, summary: e.summary })),
  parts: active.flatMap((r, i) =>
    v.recommendations
      .filter((x) => x.requirementId === r.id)
      .sort((a, b) => a.rank - b.rank)
      .map((x) => ({
        no: `${String.fromCharCode(65 + i)}-${x.rank}`,
        repo: x.repoFullName,
        claim: x.claim,
        license: x.license,
        use: x.useMode,
        via: x.discoveredVia,
      })),
  ),
};
writeFileSync("fixtures/recorded/demo.json", JSON.stringify(demo, null, 2));
console.log(`demo: ${demo.events.length} events, ${demo.parts.length} parts from ${FIXTURE_FILE}`);
await db.close();
