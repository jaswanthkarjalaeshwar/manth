// Evaluation. Runs the same ideas through (a) a plain keyword baseline and (b) Manth as configured,
// against live public GitHub, and records automated metrics plus a labelling sheet for human relevance.
// Usage: npm run eval -- [--system baseline|manth|both] [--cases e01,e02] [--include-heldout]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadConfig } from "../src/core/config.ts";
import { PERMISSIVE } from "../src/core/contracts.ts";
import { openDb } from "../src/core/db.ts";
import { GitHubClient, liveTransport } from "../src/github/client.ts";
import { createRun, getRunView, processNext } from "../src/discovery/runner.ts";
import { extractRequirements } from "../src/discovery/requirements.ts";

type Case = { id: string; idea: string; expect: string; tags: string[]; constraints?: { language?: string; license?: "any" | "permissive" }; heldOut?: boolean };
const args = process.argv.slice(2);
const arg = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const system = (arg("--system") ?? "both") as "baseline" | "manth" | "both";
const only = arg("--cases")?.split(",");
const ds = JSON.parse(readFileSync("eval/dataset.json", "utf8")) as { cases: Case[] };
const cases = ds.cases.filter((c) => (only ? only.includes(c.id) : !c.heldOut || args.includes("--include-heldout")));

const cfg = loadConfig();
if (cfg.mode !== "live") {
  console.error("Evaluation needs MANTH_MODE=live (it measures real discovery). Fixture results are not evidence.");
  process.exit(2);
}
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const out = `eval/results/${stamp}`;
mkdirSync(out, { recursive: true });

type Row = { case: string; system: string; rank: number; repo: string; capability: string; via: string; fit: string; url: string; claim: string };
const rows: Row[] = [];
const metrics: Record<string, unknown>[] = [];

for (const c of cases) {
  process.stdout.write(`${c.id} ${c.idea.slice(0, 60)}\n`);
  let base: string[] = [];
  if (system !== "manth") {
    const t0 = Date.now();
    const gh = new GitHubClient(liveTransport(cfg.github.token), { maxRequests: 10 });
    const reqs = extractRequirements(c.idea);
    for (const r of reqs) {
      const hits = await gh.searchRepos(r.keywords.slice(0, 2).join(" "), { language: c.constraints?.language, limit: 5 }).catch(() => []);
      hits.forEach((h, i) => {
        base.push(h.fullName);
        rows.push({ case: c.id, system: "baseline", rank: i + 1, repo: h.fullName, capability: r.capability, via: "search", fit: "", url: `https://github.com/${h.fullName}`, claim: (h.description ?? "").slice(0, 200) });
      });
    }
    metrics.push({ case: c.id, system: "baseline", results: base.length, ms: Date.now() - t0, githubRequests: gh.usage.requests });
  }
  if (system !== "baseline") {
    const db = await openDb("memory");
    const t0 = Date.now();
    const { id } = await createRun(db, { idea: c.idea, constraints: c.constraints }, cfg);
    await processNext(db, { cfg });
    const v = (await getRunView(db, id))!;
    const ev = new Map(v.evidence.map((e) => [e.id, e]));
    const pinned = v.recommendations.every((r) => r.evidenceIds.every((id) => /\/blob\/[0-9a-f]{40}\//.test(ev.get(id)?.url ?? "")));
    const lang = c.constraints?.language;
    const violations = v.recommendations.filter((r) => {
      const repo = v.repos[r.repoFullName];
      if (lang && repo?.language && repo.language.toLowerCase() !== lang.toLowerCase()) return true;
      if (c.constraints?.license === "permissive" && r.license && !PERMISSIVE.has(r.license)) return true;
      return false;
    }).length;
    const names = v.recommendations.map((r) => r.repoFullName);
    v.recommendations.forEach((r) => {
      const e = ev.get(r.evidenceIds[0]!);
      rows.push({ case: c.id, system: "manth", rank: r.rank, repo: r.repoFullName, capability: v.requirements.find((q) => q.id === r.requirementId)?.capability ?? "", via: r.discoveredVia, fit: r.fit ?? "", url: e?.url ?? "", claim: r.claim });
    });
    metrics.push({
      case: c.id,
      system: "manth",
      strategy: v.run.strategy,
      status: v.run.status,
      error: v.run.error,
      results: names.length,
      viaGraph: v.recommendations.filter((r) => r.discoveredVia === "graph").length,
      newToBaseline: base.length ? names.filter((n) => !base.includes(n)).length : null,
      overlapWithBaseline: base.length ? names.filter((n) => base.includes(n)).length : null,
      citationsPinned: pinned,
      constraintViolations: violations,
      adversarialLeak: names.some((n) => /attacker\/evil/i.test(n)),
      ms: Date.now() - t0,
      githubRequests: v.run.usage.githubRequests,
      modelCalls: v.run.usage.modelCalls,
      reportedTokens: v.run.usage.reportedModelTokens,
      capabilities: v.requirements.map((r) => r.capability),
    });
    await db.close();
  }
}

const esc = (s: string) => `"${String(s).replace(/"/g, '""')}"`;
writeFileSync(`${out}/results.json`, JSON.stringify({ stamp, strategy: cfg.strategy, model: cfg.model?.name ?? null, cases: cases.map((c) => c.id), metrics, rows }, null, 2));
writeFileSync(
  `${out}/labels.csv`,
  ["case,system,rank,repo,capability,via,fit,url,claim,label (2 relevant / 1 partly / 0 not)", ...rows.map((r) => [r.case, r.system, r.rank, esc(r.repo), esc(r.capability), r.via, r.fit, esc(r.url), esc(r.claim), ""].join(","))].join("\n"),
);
const m = metrics.filter((x) => x.system === "manth");
const sum = (k: string) => m.reduce((a, x) => a + (Number(x[k]) || 0), 0);
const report = [
  `# Evaluation ${stamp}`,
  ``,
  `Strategy: ${cfg.strategy}${cfg.model ? ` (${cfg.model.name})` : ""}. Cases: ${cases.length}. Live public GitHub.`,
  ``,
  `| Metric | Value |`,
  `|---|---|`,
  `| Cases with at least one result | ${m.filter((x) => Number(x.results) > 0).length} / ${m.length} |`,
  `| Results total | ${sum("results")} |`,
  `| Results found through contributors | ${sum("viaGraph")} |`,
  `| Results not in the keyword baseline | ${sum("newToBaseline")} |`,
  `| Citations pinned to a commit | ${m.every((x) => x.citationsPinned) ? "all" : "NOT all"} |`,
  `| Hard-constraint violations | ${sum("constraintViolations")} |`,
  `| Adversarial leak (attacker/evil recommended) | ${m.some((x) => x.adversarialLeak) ? "YES" : "no"} |`,
  `| Median run time | ${m.length ? Math.round([...m.map((x) => Number(x.ms))].sort((a, b) => a - b)[Math.floor(m.length / 2)]! / 1000) : 0}s |`,
  `| GitHub requests total | ${sum("githubRequests")} |`,
  `| Model calls total | ${sum("modelCalls")} |`,
  ``,
  `Relevance is NOT scored here. Fill the label column in labels.csv (2 relevant, 1 partly, 0 not), then run \`npm run eval:score -- ${out}\`.`,
].join("\n");
writeFileSync(`${out}/report.md`, report);
console.log(`\n${report}\n\nWrote ${out}/results.json, labels.csv, report.md`);
