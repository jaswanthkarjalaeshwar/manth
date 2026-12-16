// Builds fixtures/recorded/showcase.json from a finished run, through the running app's API.
// Usage: node scripts/build-showcase.mjs <run_id>   (Manth must be running on 127.0.0.1:3100)
import { writeFileSync } from "node:fs";
const id = process.argv[2];
if (!/^run_[a-f0-9]{16}$/.test(id ?? "")) { console.error("Usage: node scripts/build-showcase.mjs run_<id>"); process.exit(2); }
const base = "http://127.0.0.1:3100";
const v = await fetch(`${base}/api/runs/${id}`).then((r) => r.json());
const active = v.requirements.filter((r) => r.status === "active");
const ev = new Map(v.evidence.map((e) => [e.id, e]));
const parts = active.flatMap((req, i) =>
  v.recommendations.filter((r) => r.requirementId === req.id).sort((a, b) => a.rank - b.rank).map((r) => {
    const repo = v.repos[r.repoFullName] ?? {};
    const e = ev.get(r.evidenceIds[0]);
    return {
      no: `${String.fromCharCode(65 + i)}-${r.rank}`, capability: req.capability, repo: r.repoFullName, owner: r.repoFullName.split("/")[0],
      plain: r.plain ?? repo.description ?? "", fit: r.fit ?? null, fitReason: r.fitReason ?? null, license: r.license, useMode: r.useMode,
      via: r.discoveredVia, lineage: r.lineage.map((s) => s.label), stars: repo.stars ?? 0, pushedAt: repo.pushedAt ?? null, createdAt: repo.createdAt ?? null,
      evidence: e ? { path: e.path, sha: e.sha, url: e.url, lineStart: e.lineStart, excerpt: e.excerpt.split("\n").slice(0, 14).join("\n") } : null,
    };
  }),
);
const out = {
  runId: id, recordedAt: v.run.updatedAt, idea: v.run.idea, mode: v.run.mode, strategy: v.run.strategy, usage: v.run.usage,
  capabilities: active.map((r, i) => ({ letter: String.fromCharCode(65 + i), capability: r.capability, intent: r.intent ?? null, parts: parts.filter((p) => p.capability === r.capability).length })),
  parts,
};
writeFileSync("fixtures/recorded/showcase.json", JSON.stringify(out, null, 2));
console.log(`showcase: ${out.capabilities.length} capabilities, ${parts.length} parts, ${parts.filter((p) => p.via === "graph").length} via contributors`);
